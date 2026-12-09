const FINISH_TIMEOUT_MS = 2000;

function createAndroidSpeechService(plugin) {
  let current = null;
  return {
    available: Boolean(plugin?.recognize),
    usesSystemUI: true,
    start({ onEnd }) {
      if (!plugin?.recognize || current) return false;
      const request = {};
      current = request;
      function finish(result) {
        if (current !== request) return;
        current = null;
        onEnd(result);
      }
      plugin.recognize().then(
        result => finish({ text: (result.text ?? '').trim(), failed: false }),
        () => finish({ text: '', failed: true })
      );
      return true;
    },
    stop() {},
    cancel() { current = null; }
  };
}

/** Speech adapter. No DOM or application state dependencies. */
export function createSpeechService(browser = window) {
  if (browser.Capacitor?.getPlatform?.() === 'android') {
    return createAndroidSpeechService(browser.Capacitor.Plugins?.BlipSpeech);
  }
  const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
  let active = null;
  let blocked = false;
  let finishTimer = null;
  let stopActive = null;

  function detach() {
    clearTimeout(finishTimer);
    finishTimer = null;
    const recognition = active;
    active = null;
    stopActive = null;
    if (recognition) recognition.onend = recognition.onresult = recognition.onerror = null;
    return recognition;
  }

  function cancel() {
    try { detach()?.abort(); } catch { /* Already stopped. */ }
  }

  return {
    get available() { return Boolean(Recognition) && !blocked; },
    start({ onTranscript, onEnd }) {
      cancel();
      let finalText = '';
      let interim = '';
      let failed = false;
      try {
        const recognition = new Recognition();
        active = recognition;
        recognition.lang = 'en-US';
        recognition.continuous = true;
        recognition.interimResults = true;
        function finish(abort = false) {
          if (active !== recognition) return;
          if (abort) cancel();
          else detach();
          onEnd({ text: (finalText + interim).trim().replace(/,\s*$/, ''), failed });
        }
        recognition.onresult = event => {
          interim = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            if (result.isFinal) finalText += result[0].transcript.trim() + ', ';
            else interim += result[0].transcript;
          }
          onTranscript(finalText + interim);
        };
        recognition.onerror = event => {
          if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(event.error)) {
            failed = true;
            blocked = true;
            finish(true);
          }
        };
        recognition.onend = () => finish();
        stopActive = () => {
          if (active !== recognition || finishTimer !== null) return;
          // Some WebViews never emit end after stop. Preserve any usable transcript.
          finishTimer = setTimeout(() => finish(true), FINISH_TIMEOUT_MS);
          try { recognition.stop(); } catch { finish(true); }
        };
        recognition.start();
        return true;
      } catch {
        blocked = true;
        cancel();
        return false;
      }
    },
    stop() { stopActive?.(); },
    cancel
  };
}
