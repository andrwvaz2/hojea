//! Datos y archivos de la app. Es Core.kt de Android en Rust: mismas llamadas, mismo library.json.
use base64::Engine;
use serde_json::{json, Map, Value};
use sha1::{Digest, Sha1};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

pub type Res<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub struct Resource {
    pub mime: &'static str,
    pub body: Vec<u8>,
    pub csp: Option<&'static str>,
    pub cache: &'static str,
}

pub const APP_CSP: &str = "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; \
    object-src 'none'; form-action 'none'; base-uri 'none'";
// Los libros nunca ejecutan código ni salen a la red.
pub const BOOK_CSP: &str = "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline' data:; script-src 'none'; \
    object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

struct Build {
    id: String,
    path: PathBuf,
    zip: ZipWriter<File>,
    seen: HashSet<String>,
}

struct Open {
    id: String,
    zip: ZipArchive<File>,
    names: HashMap<String, (usize, u64)>,
}

pub struct Core {
    dir: PathBuf,
    db: Value,
    open: Option<Open>,
    build: Option<Build>,
}

fn temp(books: &Path) -> PathBuf {
    static N: AtomicU64 = AtomicU64::new(0);
    books.join(format!("{}-{}.tmp", std::process::id(), N.fetch_add(1, Ordering::Relaxed)))
}
fn text<'a>(a: &'a Value, k: &str) -> Res<&'a str> {
    a[k].as_str().ok_or_else(|| format!("falta {k}").into())
}
fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

impl Core {
    pub fn new(dir: PathBuf) -> Res<Core> {
        fs::create_dir_all(dir.join("books"))?;
        fs::create_dir_all(dir.join("covers"))?;
        // Restos de importaciones interrumpidas.
        for e in fs::read_dir(dir.join("books"))?.flatten() {
            if e.path().extension().is_some_and(|x| x == "tmp") {
                let _ = fs::remove_file(e.path());
            }
        }
        let db = load(&dir)?;
        Ok(Core { dir, db, open: None, build: None })
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn save(&self) -> Res<()> {
        let [new, main, bak] = ["library.json.new", "library.json", "library.json.bak"].map(|n| self.dir.join(n));
        let mut f = File::create(&new)?;
        f.write_all(&serde_json::to_vec(&self.db)?)?;
        f.sync_all()?;
        drop(f);
        if main.exists() {
            fs::rename(&main, &bak)?;
        }
        fs::rename(&new, &main)?;
        Ok(())
    }

    fn table(&mut self, name: &str) -> &mut Map<String, Value> {
        self.db[name].as_object_mut().unwrap() // load() garantiza que existe
    }
    fn books(&self) -> PathBuf {
        self.dir.join("books")
    }
    fn book_file(&self, id: &str) -> Res<PathBuf> {
        Ok(self.books().join(format!("{id}.{}", text(&self.db["books"][id], "type")?)))
    }
    fn cover_file(&self, id: &str) -> PathBuf {
        self.dir.join("covers").join(format!("{id}.jpg"))
    }

    // ---------- llamadas desde la interfaz ----------

    pub fn call(&mut self, method: &str, a: Value) -> Res<Value> {
        match method {
            "state" => return Ok(self.db.clone()),
            "settings" => {
                let patch = a.as_object().cloned().unwrap_or_default();
                self.table("settings").extend(patch);
                self.save()?;
            }
            "updateBook" => {
                let patch = a["patch"].as_object().cloned().unwrap_or_default();
                match self.table("books").get_mut(text(&a, "id")?).and_then(Value::as_object_mut) {
                    Some(b) => b.extend(patch),
                    None => return Ok(json!(false)),
                }
                self.save()?;
            }
            "deleteBook" => self.delete_book(text(&a, "id")?)?,
            "putMark" => {
                let id = text(&a, "id")?.to_string();
                self.table("marks").insert(id, a);
                self.save()?;
            }
            "deleteMark" => {
                self.table("marks").remove(text(&a, "id")?);
                self.save()?;
            }
            "setCover" => {
                let id = text(&a, "id")?;
                self.book_file(id)?;
                fs::write(self.cover_file(id), decode64(text(&a, "data")?)?)?;
            }
            // Estadísticas: un registro por día ("2026-12-24").
            "putDay" => {
                let day = text(&a, "day")?.to_string();
                self.table("days").insert(day, a["data"].clone());
                self.save()?;
            }
            // MOBI, AZW3 y TXT se convierten una sola vez a EPUB al importarlos.
            "buildStart" => {
                let id = text(&a, "id")?.to_string();
                self.book_file(&id)?;
                self.abort_build();
                let path = temp(&self.books());
                self.build = Some(Build { id, zip: ZipWriter::new(File::create(&path)?), path, seen: HashSet::new() });
            }
            "buildEntry" => {
                let b = self.build.as_mut().ok_or("sin conversión en curso")?;
                let name = text(&a, "name")?;
                if b.seen.insert(name.to_string()) {
                    b.zip.start_file(name, SimpleFileOptions::default().compression_method(CompressionMethod::Deflated))?;
                    match a["b64"].as_str() {
                        Some(s) => b.zip.write_all(&decode64(s)?)?,
                        None => b.zip.write_all(text(&a, "text")?.as_bytes())?,
                    }
                }
            }
            "buildAbort" => self.abort_build(),
            "buildEnd" => {
                let b = self.build.take().ok_or("sin conversión en curso")?;
                b.zip.finish()?.sync_all()?;
                let old = self.book_file(&b.id)?;
                fs::rename(&b.path, self.books().join(format!("{}.epub", b.id)))?;
                let book = &mut self.db["books"][&b.id];
                book["format"] = book["type"].take();
                book["type"] = json!("epub");
                self.save()?;
                let _ = fs::remove_file(old);
            }
            "entries" => {
                let o = self.zip(text(&a, "id")?)?;
                return Ok(o.names.iter().map(|(k, v)| (k.clone(), json!(v.1))).collect::<Map<_, _>>().into());
            }
            _ => return Err(format!("método desconocido: {method}").into()),
        }
        Ok(json!(true))
    }

    fn abort_build(&mut self) {
        if let Some(b) = self.build.take() {
            drop(b.zip); // Windows no borra archivos abiertos
            let _ = fs::remove_file(b.path);
        }
    }

    fn delete_book(&mut self, id: &str) -> Res<()> {
        let Ok(file) = self.book_file(id) else { return Ok(()) };
        self.open = None;
        let _ = fs::remove_file(file);
        let _ = fs::remove_file(self.cover_file(id));
        self.table("books").remove(id);
        self.table("marks").retain(|_, m| m["book"] != id);
        self.save()
    }

    /// Registra en la biblioteca un archivo ya copiado con `copy_in`. Devuelve {book}, {dup} o {err}.
    pub fn add(&mut self, c: Copied, name: &str) -> Res<Value> {
        let Some(kind) = detect(&c.path, name)? else { return Ok(json!({ "err": "formato" })) };
        if self.db["books"].get(&c.id).is_some() {
            return Ok(json!({ "dup": c.id }));
        }
        let file = self.books().join(format!("{}.{kind}", c.id));
        fs::rename(&c.path, &file)?;
        let lower = name.to_lowercase();
        let ext = [".epub", ".mobi", ".azw3", ".azw", ".prc", ".txt", ".text"].iter().find(|x| lower.ends_with(**x)).map_or(0, |x| x.len());
        let title = name[..name.len() - ext].replace('_', " ");
        let b = json!({ "id": c.id, "type": kind, "title": title.trim(), "author": "", "size": fs::metadata(&file)?.len(),
            "added": now(), "opened": 0, "progress": 0, "ready": false });
        self.table("books").insert(c.id.clone(), b.clone());
        self.save()?;
        Ok(json!({ "book": b }))
    }

    // ---------- recursos para la ventana ----------

    fn zip(&mut self, id: &str) -> Res<&mut Open> {
        if self.open.as_ref().is_none_or(|o| o.id != id) {
            let mut zip = ZipArchive::new(File::open(self.book_file(id)?)?)?;
            let mut names = HashMap::new();
            for i in 0..zip.len() {
                let e = zip.by_index_raw(i)?;
                if e.is_file() {
                    // Hay EPUB con nombres en UTF-8 sin la marca que lo declara.
                    let name = String::from_utf8(e.name_raw().to_vec()).unwrap_or_else(|_| e.name().to_string());
                    names.insert(name, (i, e.size()));
                }
            }
            self.open = Some(Open { id: id.to_string(), zip, names });
        }
        Ok(self.open.as_mut().unwrap())
    }

    /// Recursos de los libros: /b/<id>/<ruta>, /raw/<id>/<a>-<b> y /covers/<id>.jpg. None si no existe.
    pub fn resource(&mut self, path: &str, query: Option<&str>) -> Option<Resource> {
        let (area, rest) = path.trim_start_matches('/').split_once('/')?;
        match area {
            "b" => {
                let (id, name) = rest.split_once('/')?;
                let name = decode(name);
                let o = self.zip(id).ok()?;
                let i = o.names.get(&name).or_else(|| {
                    let l = name.to_lowercase();
                    o.names.iter().find(|(k, _)| k.to_lowercase() == l).map(|(_, v)| v)
                })?.0;
                let mut body = Vec::new();
                o.zip.by_index(i).ok()?.read_to_end(&mut body).ok()?;
                let mime = if query == Some("html") { "text/html" } else { mime(&name) };
                Some(Resource { mime, body, csp: Some(BOOK_CSP), cache: "no-store" })
            }
            "raw" => {
                let (id, range) = rest.split_once('/')?;
                let (a, b) = range.split_once('-')?;
                let mut f = File::open(self.book_file(id).ok()?).ok()?;
                let (a, b): (u64, u64) = (a.parse().ok()?, b.parse().ok()?);
                let b = b.min(f.metadata().ok()?.len());
                if b <= a || b - a > 16 << 20 {
                    return None;
                }
                let mut body = vec![0; (b - a) as usize];
                f.seek(SeekFrom::Start(a)).ok()?;
                f.read_exact(&mut body).ok()?;
                Some(Resource { mime: "application/octet-stream", body, csp: Some(APP_CSP), cache: "no-store" })
            }
            "covers" => {
                let id = rest.strip_suffix(".jpg")?;
                self.book_file(id).ok()?;
                let body = fs::read(self.cover_file(id)).ok()?;
                Some(Resource { mime: "image/jpeg", body, csp: None, cache: "max-age=86400" })
            }
            _ => None,
        }
    }
}

fn load(dir: &Path) -> Res<Value> {
    let mut db = json!({});
    for n in ["library.json", "library.json.bak"] {
        match fs::read(dir.join(n)) {
            Ok(b) => {
                if let Ok(v @ Value::Object(_)) = serde_json::from_slice(&b) {
                    db = v;
                    break;
                }
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            // Si no se puede leer, seguir borraría la biblioteca al primer cambio.
            Err(e) => return Err(e.into()),
        }
    }
    for k in ["books", "marks", "days", "settings"] {
        if !db[k].is_object() {
            db[k] = json!({});
        }
    }
    Ok(db)
}

/// Copia temporal de un archivo por importar; se borra sola si no llega a la biblioteca.
pub struct Copied {
    id: String,
    path: PathBuf,
}
impl Drop for Copied {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}
/// Va aparte de `Core` para no bloquear la ventana mientras se copia un archivo grande.
pub fn copy_in(dir: &Path, from: &Path) -> Res<Copied> {
    let mut c = Copied { id: String::new(), path: temp(&dir.join("books")) };
    let (mut src, mut out, mut sha, mut buf) = (File::open(from)?, File::create(&c.path)?, Sha1::new(), vec![0; 1 << 16]);
    loop {
        let n = src.read(&mut buf)?;
        if n == 0 {
            break;
        }
        sha.update(&buf[..n]);
        out.write_all(&buf[..n])?;
    }
    out.sync_all()?;
    c.id = sha.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>()[..20].to_string();
    Ok(c)
}

fn detect(path: &Path, name: &str) -> Res<Option<&'static str>> {
    let mut head = Vec::new();
    File::open(path)?.take(4096).read_to_end(&mut head)?;
    if head.starts_with(b"PK") {
        let epub = ZipArchive::new(File::open(path)?).is_ok_and(|z| z.index_for_name("META-INF/container.xml").is_some());
        return Ok(epub.then_some("epub"));
    }
    if head.get(60..68) == Some(b"BOOKMOBI") {
        return Ok(Some("mobi"));
    }
    let lower = name.to_lowercase();
    let utf16 = head.starts_with(&[0xff, 0xfe]) || head.starts_with(&[0xfe, 0xff]);
    let txt = (lower.ends_with(".txt") || lower.ends_with(".text")) && !head.is_empty() && (utf16 || !head.contains(&0));
    Ok(txt.then_some("txt"))
}

/// Libros que se buscan al importar una carpeta. Los .txt no: casi siempre son otra cosa.
pub fn is_book(p: &Path) -> bool {
    p.extension().is_some_and(|e| ["epub", "mobi", "azw3", "azw", "prc"].contains(&e.to_string_lossy().to_lowercase().as_str()))
}

fn decode64(s: &str) -> Res<Vec<u8>> {
    Ok(base64::engine::general_purpose::STANDARD.decode(s)?)
}

pub fn decode(s: &str) -> String {
    percent_encoding::percent_decode_str(s).decode_utf8_lossy().into_owned()
}

pub fn mime(name: &str) -> &'static str {
    match name.rsplit('.').next().unwrap_or("").to_lowercase().as_str() {
        "html" => "text/html",
        "htm" | "xhtml" | "xht" => "application/xhtml+xml",
        "js" => "text/javascript",
        "css" => "text/css",
        "svg" => "image/svg+xml",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "txt" => "text/plain",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "xml" | "opf" | "ncx" => "application/xml",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("hojea-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }
    fn import(c: &mut Core, name: &str, data: &[u8]) -> Value {
        let f = c.dir().join(name);
        fs::write(&f, data).unwrap();
        let t = copy_in(c.dir(), &f).unwrap();
        c.add(t, name).unwrap()
    }
    fn temps(c: &Core) -> usize {
        fs::read_dir(c.books()).unwrap().flatten().filter(|e| e.path().extension().is_some_and(|x| x == "tmp")).count()
    }

    #[test]
    fn library() {
        let d = fresh("biblioteca");
        let mut c = Core::new(d.clone()).unwrap();
        let b = import(&mut c, "Mi_libro.TXT", "Había una vez".as_bytes())["book"].clone();
        let id = b["id"].as_str().unwrap().to_string();
        assert_eq!((b["title"].as_str(), b["type"].as_str()), (Some("Mi libro"), Some("txt")));
        assert_eq!(import(&mut c, "copia.txt", "Había una vez".as_bytes())["dup"], json!(id));
        assert_eq!(import(&mut c, "foto.png", b"\x89PNG")["err"], "formato");
        assert_eq!(import(&mut c, "falso.epub", b"PK\x03\x04 no es un zip")["err"], "formato");
        assert_eq!(temps(&c), 0);

        // conversión a EPUB y lectura de sus partes
        c.call("buildStart", json!({ "id": id })).unwrap();
        c.call("buildEntry", json!({ "name": "O/capítulo 1.xhtml", "text": "<p>ñ</p>" })).unwrap();
        c.call("buildEntry", json!({ "name": "O/i.png", "b64": "iVBORw==" })).unwrap();
        c.call("buildEnd", json!({})).unwrap();
        assert_eq!(c.call("entries", json!({ "id": id })).unwrap()["O/i.png"], 4);
        let r = c.resource(&format!("/b/{id}/O/cap%C3%ADtulo%201.XHTML"), None).unwrap();
        assert_eq!((r.mime, r.body.as_slice(), r.csp), ("application/xhtml+xml", "<p>ñ</p>".as_bytes(), Some(BOOK_CSP)));
        assert!(c.resource(&format!("/b/{id}/../../library.json"), None).is_none());
        assert!(c.resource("/covers/../library.jpg", None).is_none());

        // lo guardado sobrevive al reinicio y al daño del archivo principal
        c.call("putMark", json!({ "id": "m", "book": id, "note": "hola" })).unwrap();
        c.call("updateBook", json!({ "id": id, "patch": { "progress": 0.5 } })).unwrap();
        fs::write(d.join("library.json"), "{roto").unwrap();
        let mut c = Core::new(d.clone()).unwrap();
        assert_eq!(c.db["marks"]["m"]["note"], "hola");
        c.call("deleteBook", json!({ "id": id })).unwrap();
        assert_eq!((c.db["marks"].clone(), fs::read_dir(c.books()).unwrap().count()), (json!({}), 0));
        fs::remove_dir_all(d).unwrap();
    }
}
