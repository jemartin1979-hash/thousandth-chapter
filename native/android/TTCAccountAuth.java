package com.thousandthchapter.library;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.OAuthProvider;
import java.util.Arrays;

/** Apple account management never calls the native sign-in/create-user flow. */
@CapacitorPlugin(name = "TTCAccountAuth")
public class TTCAccountAuth extends Plugin {
    private boolean busy = false;

    @PluginMethod public void linkApple(PluginCall call) { begin(call, false); }
    @PluginMethod public void unlinkAfterAppleVerification(PluginCall call) { begin(call, true); }

    private void begin(PluginCall call, boolean unlink) {
        if (busy) { call.reject("Another account operation is running.", "auth/operation-in-progress"); return; }
        String token = call.getString("token"), uid = call.getString("uid"), remove = call.getString("removeProvider");
        if (token == null || token.length() > 16384 || uid == null || uid.isEmpty() ||
            (unlink && !Arrays.asList("password", "google.com", "facebook.com").contains(remove))) {
            call.reject("Invalid account operation.", "auth/invalid-argument"); return;
        }
        FirebaseAuth auth = FirebaseAuth.getInstance();
        if (!"thousandth-chapter-dev".equals(FirebaseApp.getInstance().getOptions().getProjectId())) {
            call.reject("Unexpected authentication project.", "auth/configuration-not-found"); return;
        }
        busy = true;
        auth.signOut();
        auth.signInWithCustomToken(token).addOnSuccessListener(result -> {
            FirebaseUser user = result.getUser();
            if (!sameUser(auth, user, uid)) { fail(call, auth, "Account changed; operation cancelled.", null); return; }
            if (getActivity() == null || getActivity().isFinishing()) { fail(call, auth, "The account screen was closed.", null); return; }
            OAuthProvider provider = OAuthProvider.newBuilder("apple.com").setScopes(Arrays.asList("email", "name")).build();
            if (unlink) {
                if (!hasProvider(user, "apple.com") || !hasProvider(user, remove)) { fail(call, auth, "Sign-in methods changed.", null); return; }
                user.startActivityForReauthenticateWithProvider(getActivity(), provider).addOnSuccessListener(verified -> {
                    if (!sameUser(auth, verified.getUser(), uid)) { fail(call, auth, "Apple account did not match.", null); return; }
                    user.reload().addOnSuccessListener(ignored -> {
                        if (!sameUser(auth, user, uid) || !hasProvider(user, "apple.com") || !hasProvider(user, remove)) {
                            fail(call, auth, "Sign-in methods changed; disconnect cancelled.", null); return;
                        }
                        user.unlink(remove).addOnSuccessListener(unlinked -> finish(call, auth, unlinked.getUser(), uid))
                            .addOnFailureListener(error -> fail(call, auth, "Unable to disconnect.", error));
                    }).addOnFailureListener(error -> fail(call, auth, "Unable to refresh sign-in methods.", error));
                }).addOnFailureListener(error -> fail(call, auth, "Apple verification was not completed.", error));
            } else {
                if (hasProvider(user, "apple.com")) { fail(call, auth, "Apple is already connected.", null); return; }
                user.startActivityForLinkWithProvider(getActivity(), provider)
                    .addOnSuccessListener(linked -> finish(call, auth, linked.getUser(), uid))
                    .addOnFailureListener(error -> fail(call, auth, "Unable to connect Apple.", error));
            }
        }).addOnFailureListener(error -> fail(call, auth, "Unable to verify the current account.", error));
    }

    @Override protected void handleOnDestroy() {
        if (busy) { FirebaseAuth.getInstance().signOut(); busy = false; }
        super.handleOnDestroy();
    }

    private boolean hasProvider(FirebaseUser user, String id) {
        return user.getProviderData().stream().anyMatch(provider -> id.equals(provider.getProviderId()));
    }
    private boolean sameUser(FirebaseAuth auth, FirebaseUser user, String uid) {
        return user != null && uid.equals(user.getUid()) && auth.getCurrentUser() != null && uid.equals(auth.getCurrentUser().getUid());
    }
    private void finish(PluginCall call, FirebaseAuth auth, FirebaseUser user, String uid) {
        if (!sameUser(auth, user, uid)) { fail(call, auth, "Account changed; refresh your sign-in methods.", null); return; }
        auth.signOut(); busy = false;
        JSObject result = new JSObject(); result.put("uid", uid); call.resolve(result);
    }
    private void fail(PluginCall call, FirebaseAuth auth, String message, Exception error) {
        auth.signOut(); busy = false;
        String code = error instanceof FirebaseAuthException ? ((FirebaseAuthException)error).getErrorCode() : "auth/operation-failed";
        call.reject(message, code);
    }
}
