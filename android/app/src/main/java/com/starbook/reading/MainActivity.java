package com.starbook.reading;

import android.os.Bundle;
import android.os.Build;
import android.view.View;
import android.view.MotionEvent;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.webkit.CookieManager;
import android.widget.Toast;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsAnimationCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private long lastExitPress;
    private boolean keyboardVisible;
    private int keyboardInset;
    private boolean readingAppActive=true;
    private Insets systemInsets = Insets.NONE;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // The bundled https://localhost UI signs in to a separate HTTPS API.
        CookieManager.getInstance().setAcceptThirdPartyCookies(bridge.getWebView(), true);
        // Native selection can cancel DOM pointer events while a finger is still down.
        // Observe the real release without consuming the WebView's scroll/selection gesture.
        bridge.getWebView().setOnTouchListener((view,event) -> {
            int action=event.getActionMasked();
            if(action==MotionEvent.ACTION_DOWN||action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_CANCEL){
                boolean active=action==MotionEvent.ACTION_DOWN;
                bridge.getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent('bookbag:text-touch',{detail:{active:"+active+"}}));",null);
            }
            return false;
        });
        configureVisibleWindow();
        bridge.addWebViewListener(new WebViewListener(){
            @Override public void onPageLoaded(WebView view){publishReadingActivity(readingAppActive);}
        });
    }

    private void publishReadingActivity(boolean active){
        readingAppActive=active;if(bridge==null||bridge.getWebView()==null)return;
        bridge.getWebView().evaluateJavascript("window.BOOKBAG_APP_ACTIVE="+active+";window.dispatchEvent(new CustomEvent('bookbag:lifecycle',{detail:{active:"+active+"}}));",null);
    }
    @Override public void onResume(){super.onResume();publishReadingActivity(true);}
    @Override public void onPause(){publishReadingActivity(false);super.onPause();}

    private void configureVisibleWindow() {
        // Classic Android windows resize themselves; edge-to-edge windows need IME insets.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
            return;
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WebView webView = bridge.getWebView();
        View container = (View) webView.getParent();
        ViewCompat.setOnApplyWindowInsetsListener(container, (view, insets) -> {
            fitVisibleWindow(webView, insets);
            // The WebView is already sized to the unobscured area: do not subtract IME twice.
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.setWindowInsetsAnimationCallback(container,
            new WindowInsetsAnimationCompat.Callback(WindowInsetsAnimationCompat.Callback.DISPATCH_MODE_STOP) {
                @Override
                public WindowInsetsCompat onProgress(WindowInsetsCompat insets, List<WindowInsetsAnimationCompat> animations) {
                    fitVisibleWindow(webView, insets);
                    return insets;
                }
            });
        webView.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> publishVisibleWindow());
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView view) {
                ViewCompat.requestApplyInsets(container);
                view.post(() -> publishVisibleWindow());
            }
        });
        ViewCompat.requestApplyInsets(container);
    }

    private void fitVisibleWindow(WebView webView, WindowInsetsCompat insets) {
        systemInsets = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
        keyboardVisible = insets.isVisible(WindowInsetsCompat.Type.ime());
        keyboardInset = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
        int bottom = Math.max(systemInsets.bottom, keyboardInset);
        ViewGroup.MarginLayoutParams params = (ViewGroup.MarginLayoutParams) webView.getLayoutParams();
        if (params.leftMargin != systemInsets.left || params.topMargin != systemInsets.top ||
            params.rightMargin != systemInsets.right || params.bottomMargin != bottom) {
            params.setMargins(systemInsets.left, systemInsets.top, systemInsets.right, bottom);
            webView.setLayoutParams(params);
        }
        webView.postOnAnimation(() -> publishVisibleWindow());
    }

    private void publishVisibleWindow() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || bridge == null) return;
        WebView webView = bridge.getWebView();
        if (webView.getHeight() <= 0) return;
        float density = getResources().getDisplayMetrics().density;
        View container = (View) webView.getParent();
        try {
            JSONObject viewport = new JSONObject()
                .put("height", webView.getHeight() / density)
                .put("fullHeight", (container.getHeight() - systemInsets.top - systemInsets.bottom) / density)
                .put("keyboardVisible", keyboardVisible)
                .put("keyboardHeight", Math.max(0, keyboardInset - systemInsets.bottom) / density);
            webView.evaluateJavascript("window.BOOKBAG_NATIVE_VIEWPORT=" + viewport +
                ";window.dispatchEvent(new CustomEvent('bookbag:viewport',{detail:window.BOOKBAG_NATIVE_VIEWPORT}));", null);
        } catch (org.json.JSONException ignored) { }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        bridge.getWebView().evaluateJavascript(
            "window.bookbagHandleBack ? window.bookbagHandleBack() : false",
            result -> {
                if ("true".equals(result)) return;
                runOnUiThread(() -> {
                    if (System.currentTimeMillis() - lastExitPress < 2000) {
                        finish();
                    } else {
                        lastExitPress = System.currentTimeMillis();
                        Toast.makeText(this, "한 번 더 누르면 앱을 종료해요.", Toast.LENGTH_SHORT).show();
                    }
                });
            });
    }
}
