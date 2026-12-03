package com.thousandthchapter.library;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TTCUpdater.class);
        super.onCreate(savedInstanceState);
    }
}
