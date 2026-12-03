package com.thousandthchapter.library;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
@CapacitorPlugin(name = "TTCUpdater")
public class TTCUpdater extends Plugin {
    @PluginMethod
    public void openDownload(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.matches("https://github\\.com/jemartin1979-hash/thousandth-chapter/releases/download/android-dev-v[0-9]+\\.[0-9]+\\.[0-9]+/thousandth-chapter-android-[0-9]+\\.[0-9]+\\.[0-9]+\\.apk")) {
            call.reject("Unrecognized update address"); return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            call.resolve();
        } catch (Exception e) { call.reject("No browser available to download the APK", e); }
    }
}
