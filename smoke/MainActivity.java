package com.thethousandthchapter.app;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
public class MainActivity extends Activity {
 private WebView view;
 private boolean seeding;
 private byte[] html;
 public class Result {
  @JavascriptInterface public void complete(String value) {
   try(FileOutputStream out=openFileOutput("legacy-result.json",MODE_PRIVATE)){out.write(value.getBytes(StandardCharsets.UTF_8));}catch(IOException e){throw new RuntimeException(e);}
  }
 }
 @Override public void onCreate(Bundle b){
  super.onCreate(b);
  try {
   seeding=getPackageManager().getPackageInfo(getPackageName(),0).versionCode==124041;
   try(InputStream in=getAssets().open("page.html")){html=in.readAllBytes();}
   new File(getFilesDir(),"legacy-result.json").delete();
   view=new WebView(this);
   WebSettings s=view.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setDatabaseEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setBlockNetworkLoads(!seeding);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
   view.addJavascriptInterface(new Result(),"TTCLegacyResult");
   view.setWebViewClient(new WebViewClient(){
    @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
    @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r) {
     byte[] data=seeding && r.getUrl().toString().equals("https://localhost/")?html:new byte[0];
     return new WebResourceResponse(seeding?"text/html":"text/plain","UTF-8",new ByteArrayInputStream(data));
    }
   });
   if(seeding){setContentView(view);view.loadUrl("https://localhost/");}
   else view.loadDataWithBaseURL("https://localhost/",new String(html,StandardCharsets.UTF_8),"text/html","UTF-8",null);
  }catch(Exception e){throw new RuntimeException(e);}
 }
}
