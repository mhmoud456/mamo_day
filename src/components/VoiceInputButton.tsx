import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { authFetch } from '../utils/authFetch';

interface VoiceInputButtonProps {
  onTranscribed: (text: string) => void;
  onError?: (msg: string) => void;
  compact?: boolean;
}

export function VoiceInputButton({
  onTranscribed,
  onError,
  compact = false,
}: VoiceInputButtonProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [elapsedSecs, setElapsedSecs] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!isRecording) {
      setElapsedSecs(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSecs((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function toggleRecording() {
    if (isTranscribing) return;

    if (isRecording && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        onError?.('المتصفح لا يدعم التسجيل الصوتي عبر الميكروفون.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          onError?.('التسجيل قصير جداً، حاول التحدث بوضوح.');
          return;
        }
        await transcribeBlob(blob, mimeType);
      };

      recorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'يرجى السماح بالوصول إلى الميكروفون لتسجيل مهامك صوتياً.'
          : 'تعذّر تشغيل الميكروفون.';
      onError?.(msg);
    }
  }

  async function transcribeBlob(blob: Blob, mimeType: string) {
    setIsTranscribing(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = String(reader.result || '');
          const idx = result.indexOf(',');
          resolve(idx >= 0 ? result.slice(idx + 1) : result);
        };
        reader.onerror = () => reject(new Error('تعذّر قراءة ملف الصوت.'));
        reader.readAsDataURL(blob);
      });

      const res = await authFetch('/api/audio/transcribe', {
        method: 'POST',
        body: JSON.stringify({ audioBase64: base64, mimeType }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'فشل تفريغ التسجيل الصوتي.');
      }
      if (data.transcript) {
        onTranscribed(data.transcript);
      } else {
        onError?.('لم يتم التقاط كلام واضح في التسجيل.');
      }
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'تعذّر تفريغ الصوت.');
    } finally {
      setIsTranscribing(false);
    }
  }

  const mm = String(Math.floor(elapsedSecs / 60)).padStart(2, '0');
  const ss = String(elapsedSecs % 60).padStart(2, '0');

  return (
    <button
      type="button"
      onClick={toggleRecording}
      disabled={isTranscribing}
      className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
        isRecording
          ? 'bg-amber-500/15 border-amber-500/55 text-amber-700 dark:text-[#FBBF24]'
          : 'studio-well text-slate-700 dark:text-slate-200 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 hover:text-emerald-700 dark:hover:text-[#14F1B8]'
      } disabled:opacity-60`}
    >
      {isTranscribing ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-[#14F1B8]" />
          <span>جارٍ التفريغ...</span>
        </>
      ) : isRecording ? (
        <>
          <Square className="w-3.5 h-3.5 fill-amber-600 text-amber-600 dark:fill-[#FBBF24] dark:text-[#FBBF24]" />
          <span className="font-mono-nums">{mm}:{ss}</span>
          <span>إيقاف</span>
        </>
      ) : (
        <>
          <Mic className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
          {!compact && <span>تسجيل صوتي</span>}
        </>
      )}
    </button>
  );
}
