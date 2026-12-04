package com.thousandthchapter.library;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
@CapacitorPlugin(name = "TTCUpdater")
public class TTCUpdater extends Plugin {
    @PluginMethod
    public void setThemeStatusBar(PluginCall call) {
        String value = call.getString("color");
        if (value == null || !value.matches("#[0-9a-fA-F]{6}")) {
            call.reject("Invalid theme color"); return;
        }
        int color = Color.parseColor(value);
        getActivity().runOnUiThread(() -> {
            try {
                Window window = getActivity().getWindow();
                window.getDecorView().setBackgroundColor(color);
                View content = getActivity().findViewById(android.R.id.content);
                if (content != null) content.setBackgroundColor(color);
                View webParent = (View) getBridge().getWebView().getParent();
                if (webParent != null) webParent.setBackgroundColor(color);
                if (Build.VERSION.SDK_INT < 35) window.setStatusBarColor(color);
                double r = linear(Color.red(color)), g = linear(Color.green(color)), b = linear(Color.blue(color));
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
                controller.setAppearanceLightStatusBars(0.2126*r+0.7152*g+0.0722*b > 0.179);
                call.resolve();
            } catch (Exception e) { call.reject("Unable to apply status bar theme", e); }
        });
    }
    private double linear(int c) {
        double x = c / 255.0;
        return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    }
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
