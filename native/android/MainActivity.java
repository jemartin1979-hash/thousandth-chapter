package com.thousandthchapter.library;
import android.os.Bundle;
import android.os.Build;
import android.graphics.Rect;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsAnimation;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private int lastHeight = -1;
    private boolean lastKeyboard = false;

    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TTCUpdater.class);
        registerPlugin(TTCAccountAuth.class);
        super.onCreate(savedInstanceState);
        getWindow().setSoftInputMode((getWindow().getAttributes().softInputMode & ~WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST)
            | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        final View decor = getWindow().getDecorView();
        decor.getViewTreeObserver().addOnGlobalLayoutListener(this::publishImeGeometry);
        if (Build.VERSION.SDK_INT >= 30) {
            decor.setWindowInsetsAnimationCallback(new WindowInsetsAnimation.Callback(WindowInsetsAnimation.Callback.DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
                @Override public WindowInsets onProgress(WindowInsets insets, List<WindowInsetsAnimation> animations) {
                    publishImeGeometry();
                    return insets;
                }
                @Override public void onEnd(WindowInsetsAnimation animation) {
                    decor.post(MainActivity.this::publishImeGeometry);
                }
            });
        }
        decor.post(this::publishImeGeometry);
    }

    private void publishImeGeometry() {
        if (getBridge() == null) return;
        WebView web = getBridge().getWebView();
        if (web == null || web.getHeight() <= 0) return;
        int[] screen = new int[2];
        web.getLocationOnScreen(screen);
        int visible = web.getHeight();
        boolean keyboard = false;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsets insets = web.getRootWindowInsets();
            if (insets != null && insets.isVisible(WindowInsets.Type.ime())) {
                keyboard = true;
                int keyboardTop = getWindowManager().getCurrentWindowMetrics().getBounds().bottom
                    - insets.getInsets(WindowInsets.Type.ime()).bottom;
                // Clamp against actual WebView bounds: no double-inset when Android already resized it.
                visible = Math.min(visible, Math.max(1, keyboardTop - screen[1]));
            }
        } else {
            Rect frame = new Rect();
            web.getWindowVisibleDisplayFrame(frame);
            int overlap = Math.max(0, screen[1] + web.getHeight() - frame.bottom);
            keyboard = overlap > 100 * getResources().getDisplayMetrics().density;
            if (keyboard) visible = Math.min(visible, Math.max(1, frame.bottom - screen[1]));
        }
        int cssHeight = Math.max(1, Math.round(visible / getResources().getDisplayMetrics().density));
        if (cssHeight == lastHeight && keyboard == lastKeyboard) return;
        lastHeight = cssHeight; lastKeyboard = keyboard;
        String payload = "{height:" + cssHeight + ",keyboard:" + keyboard + "}";
        web.evaluateJavascript("window.__ttcAndroidIme=" + payload
            + ";window.dispatchEvent(new CustomEvent('ttc-android-ime',{detail:window.__ttcAndroidIme}));", null);
    }
}
