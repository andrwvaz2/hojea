// Hojea para computadora: la ventana, los diálogos de archivo y el esquema hojea:// que sirve la interfaz y los libros.
// No hay servidor ni comandos de Tauri: la interfaz solo puede pedir lo que se atiende en `call`.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod core;

use crate::core::{copy_in, decode, is_book, mime, Core, Res, Resource, APP_CSP};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::{Request, Response};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, DragDropEvent, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

struct State {
    core: Mutex<Core>,
    /// Archivos con los que se abrió la app, hasta que la interfaz esté lista (después, None).
    waiting: Mutex<Option<Vec<PathBuf>>>,
}

fn window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}
fn emit(app: &AppHandle, kind: &str, data: Value) {
    if let Some(w) = window(app) {
        let _ = w.eval(format!("onNative({}, {data})", json!(kind)));
    }
}
fn toast(app: &AppHandle, text: &str) {
    emit(app, "toast", json!({ "text": text }));
}

// ---------- importar ----------

fn scan(dir: &Path, out: &mut Vec<PathBuf>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        match e.file_type() {
            Ok(t) if t.is_dir() => scan(&e.path(), out),
            Ok(t) if t.is_file() && is_book(&e.path()) => out.push(e.path()),
            _ => {}
        }
    }
}

fn import(app: &AppHandle, paths: Vec<PathBuf>, open: bool) {
    let app = app.clone();
    std::thread::spawn(move || {
        emit(&app, "import", json!({ "i": 0, "n": 0 }));
        let mut files = Vec::new();
        for p in paths {
            if p.is_dir() { scan(&p, &mut files) } else { files.push(p) }
        }
        let (mut added, mut dup, mut bad, mut last) = (0, 0, 0, Value::Null);
        for (i, f) in files.iter().enumerate() {
            emit(&app, "import", json!({ "i": i + 1, "n": files.len() }));
            let one = || -> Res<Value> {
                let state = app.state::<State>();
                let dir = state.core.lock().unwrap().dir().to_path_buf();
                let copy = copy_in(&dir, f)?;
                let name = f.file_name().unwrap_or_default().to_string_lossy();
                let r = state.core.lock().unwrap().add(copy, &name);
                r
            };
            let r = one().unwrap_or_else(|e| { eprintln!("importar: {e}"); Value::Null });
            if r["book"].is_object() {
                added += 1;
                last = r["book"]["id"].clone();
                emit(&app, "book", r["book"].clone());
            } else if r["dup"].is_string() {
                dup += 1;
                last = r["dup"].clone();
            } else {
                bad += 1;
            }
        }
        let mut done = json!({ "added": added, "dup": dup, "bad": bad });
        if open && files.len() == 1 && last.is_string() {
            done["open"] = last;
        }
        emit(&app, "importDone", done);
    });
}

/// Libros recibidos del sistema ("Abrir con"): en los argumentos o, en Mac, como evento.
fn open_files(app: &AppHandle, files: Vec<PathBuf>) {
    let state = app.state::<State>();
    let mut waiting = state.waiting.lock().unwrap();
    match waiting.as_mut() {
        Some(w) => w.extend(files),
        None if !files.is_empty() => import(app, files, true),
        None => {}
    }
}
fn args(argv: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<PathBuf> {
    argv.into_iter().skip(1).map(|a| cwd.join(a)).filter(|p| p.is_file()).collect()
}

// ---------- llamadas desde la interfaz ----------

fn call(app: &AppHandle, method: &str, a: Value) -> Res<Value> {
    match method {
        "ready" => {
            let files = app.state::<State>().waiting.lock().unwrap().take().unwrap_or_default();
            open_files(app, files);
            #[cfg(feature = "prueba")]
            if let Some(js) = std::env::var_os("HOJEA_PRUEBA") {
                window(app).unwrap().eval(std::fs::read_to_string(js)?)?;
            }
            let dir = app.state::<State>().core.lock().unwrap().dir().display().to_string();
            return Ok(json!({ "version": app.package_info().version.to_string(), "dir": dir }));
        }
        #[cfg(feature = "prueba")]
        "prueba" => {
            println!("{}", a["text"].as_str().unwrap_or(""));
            if let Some(code) = a["exit"].as_i64() {
                std::process::exit(code as i32);
            }
        }
        "pickFiles" => {
            let app = app.clone();
            app.clone().dialog().file().add_filter("Libros (EPUB, MOBI, AZW3, TXT)", &["epub", "mobi", "azw3", "azw", "prc", "txt"])
                .pick_files(move |l| {
                    let l: Vec<_> = l.into_iter().flatten().filter_map(|p| p.into_path().ok()).collect();
                    if !l.is_empty() { import(&app, l, false) }
                });
        }
        "pickFolder" => {
            let app = app.clone();
            app.clone().dialog().file().pick_folder(move |p| {
                if let Some(p) = p.and_then(|p| p.into_path().ok()) { import(&app, vec![p], false) }
            });
        }
        // Las notas de un libro se guardan como archivo de texto donde elija la persona.
        "share" => {
            let (app, text) = (app.clone(), a["text"].as_str().unwrap_or("").to_string());
            let title: String = a["subject"].as_str().unwrap_or("").chars()
                .map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { ' ' } else { c }).take(80).collect();
            app.clone().dialog().file().set_file_name(format!("{} - notas.txt", title.trim())).add_filter("Texto", &["txt"])
                .save_file(move |p| {
                    let Some(p) = p.and_then(|p| p.into_path().ok()) else { return };
                    match std::fs::write(p, text) {
                        Ok(_) => toast(&app, "Notas guardadas"),
                        Err(_) => toast(&app, "No se pudo guardar el archivo"),
                    }
                });
        }
        // Se abre en el navegador, y solo después de que la persona lo pide.
        "openUrl" => {
            let u = Url::parse(a["url"].as_str().unwrap_or(""))?;
            if !["http", "https", "mailto"].contains(&u.scheme()) || app.opener().open_url(u.as_str(), None::<&str>).is_err() {
                toast(app, "No se pudo abrir el enlace");
            }
        }
        // Alterna la pantalla completa; con {off} solo sale. Responde si hubo cambio.
        "full" => {
            let w = window(app).ok_or("sin ventana")?;
            let on = w.is_fullscreen()?;
            if a["off"] == true && !on {
                return Ok(json!(false));
            }
            w.set_fullscreen(!on)?;
        }
        _ => return app.state::<State>().core.lock().unwrap().call(method, a),
    }
    Ok(json!(true))
}

fn serve(app: &AppHandle, req: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = req.uri().path();
    let r = if path == "/__call" {
        // Un libro no puede llegar aquí: no ejecuta código y sus etiquetas solo piden con GET.
        (req.method() == "POST").then(|| {
            let body = String::from_utf8_lossy(req.body());
            let (method, a) = body.split_once('\n').unwrap_or((&body, "{}"));
            let out = match serde_json::from_str(a).map_err(Into::into).and_then(|a| call(app, method, a)) {
                Ok(v) => json!({ "ok": v }),
                Err(e) => json!({ "err": e.to_string() }),
            };
            Resource { mime: "application/json", body: out.to_string().into_bytes(), csp: Some(APP_CSP), cache: "no-store" }
        })
    } else {
        app.state::<State>().core.lock().unwrap().resource(path, req.uri().query()).or_else(|| {
            let p = decode(path);
            let p = if p == "/" { "/index.html".into() } else { p };
            app.asset_resolver().get(p.clone())
                .map(|a| Resource { mime: mime(&p), body: a.bytes, csp: Some(APP_CSP), cache: "no-store" })
        })
    };
    let Some(r) = r else { return Response::builder().status(404).body(Vec::new()).unwrap() };
    let kind = if r.mime.starts_with("text/") { format!("{}; charset=utf-8", r.mime) } else { r.mime.into() };
    let mut b = Response::builder().header("Content-Type", kind).header("Cache-Control", r.cache).header("X-Content-Type-Options", "nosniff");
    if let Some(c) = r.csp {
        b = b.header("Content-Security-Policy", c);
    }
    b.body(r.body).unwrap()
}

fn main() {
    let app = tauri::Builder::default()
        // Dos copias abiertas se pisarían la biblioteca: la segunda le pasa sus archivos a la primera.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            if let Some(w) = window(app) {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            open_files(app, args(argv, Path::new(&cwd)));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("hojea", |ctx, req| serve(ctx.app_handle(), req))
        .setup(|app| {
            let files = args(std::env::args(), &std::env::current_dir().unwrap_or_default());
            let dir = app.path().app_data_dir()?;
            #[cfg(feature = "prueba")]
            let dir = std::env::var_os("HOJEA_DATOS").map_or(dir, PathBuf::from);
            app.manage(State { core: Mutex::new(Core::new(dir).map_err(|e| e.to_string())?), waiting: Mutex::new(Some(files)) });
            let handle = app.handle().clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::CustomProtocol(Url::parse("hojea://localhost/")?))
                .title("Hojea")
                .inner_size(1100.0, 780.0)
                .min_inner_size(420.0, 560.0)
                .initialization_script(include_str!("puente.js"))
                // La ventana solo muestra Hojea; todo lo demás se queda fuera.
                .on_navigation(|u| ["hojea", "about", "blob"].contains(&u.scheme()) || u.host_str() == Some("hojea.localhost"))
                .on_new_window(|_, _| NewWindowResponse::Deny);
            // Si algo del navegador integrado intentara salir a la red, topa con un proxy que no existe.
            // En Mac haría falta macOS 14; ahí queda la CSP.
            #[cfg(not(target_os = "macos"))]
            let window = window.proxy_url(Url::parse("http://127.0.0.1:9")?);
            window.build()?.on_window_event(move |e| {
                if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = e {
                    import(&handle, paths.clone(), false);
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("no se pudo iniciar Hojea");
    app.run(|_app, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = _event {
            open_files(_app, urls.iter().filter_map(|u| u.to_file_path().ok()).collect());
        }
    });
}
