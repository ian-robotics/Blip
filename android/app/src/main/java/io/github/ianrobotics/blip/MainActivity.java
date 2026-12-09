package io.github.ianrobotics.blip;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BlipSpeechPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
