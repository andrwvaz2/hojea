import io.github.andrwvaz2.hojea.*; import com.sun.net.httpserver.*; import java.io.*; import java.net.*; import java.nio.file.*; import java.util.*; import java.util.concurrent.*;
/** Sirve la interfaz y el Core.kt reales a Chromium para las pruebas de escritorio. */
public class Server { public static void main(String[] a) throws Exception {
  File www=new File(a[0]); final Core[] core={null}; File data=new File(a[1]); Runnable boot=()->{core[0]=new Core(data,p->{try{return new FileInputStream(new File(www,p));}catch(IOException e){return null;}});}; data.mkdirs(); boot.run();
  HttpServer s=HttpServer.create(new InetSocketAddress("127.0.0.1",Integer.parseInt(a[2])),0); s.setExecutor(Executors.newFixedThreadPool(8));
  s.createContext("/",x->{ try{ String p=x.getRequestURI().getRawPath(); byte[] out; 
    if(p.equals("/__call")){ String b=new String(x.getRequestBody().readAllBytes(),"UTF-8"); int i=b.indexOf('\n'); org.json.JSONObject r=new org.json.JSONObject();
      try{ r.put("ok",core[0].call(b.substring(0,i),new org.json.JSONObject(b.substring(i+1)))); }catch(Throwable t){ r.put("err",String.valueOf(t.getMessage())); } out=r.toString().getBytes("UTF-8"); x.sendResponseHeaders(200,out.length); }
    else if(p.equals("/__import")){ String f=new String(x.getRequestBody().readAllBytes(),"UTF-8"); out=core[0].importStream(new File(f).getName(),new FileInputStream(f)).toString().getBytes("UTF-8"); x.sendResponseHeaders(200,out.length);} 
    else if(p.equals("/__reboot")){ boot.run(); out=new byte[]{49}; x.sendResponseHeaders(200,1);} 
    else { Resource r=core[0].resource(p,x.getRequestURI().getRawQuery()); if(r==null){out=new byte[0]; x.sendResponseHeaders(404,-1);} else { out=r.getStream().readAllBytes(); x.getResponseHeaders().set("Content-Type",r.getMime()+(r.getMime().startsWith("text/")?"; charset=utf-8":"")); r.getHeaders().forEach((k,v)->x.getResponseHeaders().set(k,v)); x.sendResponseHeaders(200,out.length==0?-1:out.length);} }
    x.getResponseBody().write(out);}catch(Throwable t){t.printStackTrace();}finally{x.close();} }); s.start(); System.out.println("listo"); } }
