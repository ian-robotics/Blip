package io.github.ianrobotics.blip;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.speech.RecognizerIntent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;

@CapacitorPlugin(name = "BlipSpeech")
public class BlipSpeechPlugin extends Plugin {
    @PluginMethod
    public void recognize(PluginCall call) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        try {
            startActivityForResult(call, intent, "recognitionResult");
        } catch (ActivityNotFoundException error) {
            call.reject("No Android speech recognition app is available.", "unavailable", error);
        }
    }

    @ActivityCallback
    private void recognitionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        int status = result.getResultCode();
        if (status != Activity.RESULT_OK && status != Activity.RESULT_CANCELED
            && status != RecognizerIntent.RESULT_NO_MATCH) {
            call.reject("Android speech recognition could not finish.", "recognition_failed");
            return;
        }
        Intent data = result.getData();
        ArrayList<String> matches = status == Activity.RESULT_OK && data != null
            ? data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
        JSObject response = new JSObject();
        response.put("text", matches == null || matches.isEmpty() ? "" : matches.get(0));
        call.resolve(response);
    }
}
