import { useState, useRef, useCallback } from "react";
import axios from "axios";

/**
 * useVoiceRecorder
 * Records audio from the browser mic, sends to /api/voice/stt,
 * returns transcribed text + detected language
 */
export function useVoiceRecorder({ onTranscript, language = "en" }) {
  const [recording, setRecording]   = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError]           = useState(null);
  const mediaRecorder = useRef(null);
  const chunks        = useRef([]);

  const startRecording = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // Try webm/opus first (best for speech recognition)
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";

      mediaRecorder.current = new MediaRecorder(stream, { mimeType });
      chunks.current = [];

      mediaRecorder.current.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };

      mediaRecorder.current.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks.current, { type: mimeType });

        if (blob.size < 1000) {
          setError("Recording too short. Please hold the button and speak clearly.");
          setProcessing(false);
          return;
        }

        setProcessing(true);
        try {
          const formData = new FormData();
          formData.append("audio", blob, "recording.webm");
          formData.append("lang", language);
          formData.append("encoding", "WEBM_OPUS");

          const res = await axios.post("/api/voice/stt", formData, {
            headers: { "Content-Type": "multipart/form-data" },
            timeout: 20000,
          });

          if (res.data?.text) {
            onTranscript(res.data.text, res.data.language || language);
          } else {
            setError("Could not recognise speech. Please try again.");
          }
        } catch (err) {
          if (err.response?.status === 503) {
            setError("Voice service not configured yet. See Setup Guide Step 3.");
          } else {
            setError(`Voice error: ${err.response?.data?.error || err.message}`);
          }
        } finally {
          setProcessing(false);
        }
      };

      mediaRecorder.current.start(100); // collect chunks every 100ms
      setRecording(true);

    } catch (err) {
      if (err.name === "NotAllowedError") {
        setError("Microphone access denied. Please allow microphone access in your browser.");
      } else {
        setError(`Microphone error: ${err.message}`);
      }
    }
  }, [language, onTranscript]);

  const stopRecording = useCallback(() => {
    if (mediaRecorder.current && recording) {
      mediaRecorder.current.stop();
      setRecording(false);
    }
  }, [recording]);

  return { recording, processing, error, startRecording, stopRecording };
}
