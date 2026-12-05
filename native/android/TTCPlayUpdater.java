package com.thousandthchapter.library;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.install.model.UpdateAvailability;

/** Play-only plugin. Never fetches or installs sideloaded APKs. */
@CapacitorPlugin(name = "TTCPlayUpdater")
public class TTCPlayUpdater extends Plugin {
    @PluginMethod
    public void checkUpdate(PluginCall call) {
        try {
            AppUpdateManagerFactory.create(getContext()).getAppUpdateInfo()
                .addOnSuccessListener(info -> {
                    int status = info.updateAvailability();
                    JSObject result = new JSObject();
                    result.put("available", status == UpdateAvailability.UPDATE_AVAILABLE);
                    result.put("known", status != UpdateAvailability.UNKNOWN);
                    if (status == UpdateAvailability.UPDATE_AVAILABLE) {
                        result.put("versionCode", info.availableVersionCode());
                    }
                    call.resolve(result);
                })
                .addOnFailureListener(error -> call.reject("Google Play update check unavailable", error));
        } catch (Exception error) {
            call.reject("Google Play update check unavailable", error);
        }
    }

    @PluginMethod
    public void openStore(PluginCall call) {
        String packageName = getContext().getPackageName();
        try {
            Intent play = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + packageName));
            play.setPackage("com.android.vending");
            getActivity().startActivity(play);
            call.resolve();
        } catch (Exception unavailable) {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW,
                    Uri.parse("https://play.google.com/store/apps/details?id=" + packageName)));
                call.resolve();
            } catch (Exception error) {
                call.reject("Unable to open Google Play", error);
            }
        }
    }
}
