import MicIcon from "../../../../icons/mic_icon.svg"
import { motion } from "framer-motion"
import { useContext, useCallback, useRef, useEffect } from "react";
import { ChatContext } from "@/app/context/chatbot/ChatContext";
import { retryOperation } from "@/app/utils/retryOpernation";

const MicStoryMode = () => {
    const {
        active,
        setActive,
    } = useContext(ChatContext)!;

    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioChunksRef = useRef<Blob[]>([]); // Store audio chunks locally
    const isMicActive = active[2];
    const micActive = useRef<boolean>(false);
    const skipMicProcess = useRef<boolean>(false)

    const resetAudioStates = () => {
        micActive.current = false;
        setActive((prev: boolean[]) => {
            const c = [...prev];
            c[2] = false;
            return c;
        });
        window.dispatchEvent(new Event("tadabbur-mic-stop"));
        window.dispatchEvent(new Event("tadabbur-transcription-end"));
    };

    const startRecording = useCallback(async () => {
        try {
            console.log("🎤 Mic Request (Batch Mode)...");

            // Signal UI to show WaveForm
            window.dispatchEvent(new Event("tadabbur-mic-start"));

            audioChunksRef.current = [];
            // Clear the skip flag for this recording. Without this reset, a single
            // unmount (or a StrictMode double-mount) latches it on permanently and
            // every later recording is silently discarded.
            skipMicProcess.current = false;

            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mediaRecorder = new MediaRecorder(stream);
            mediaRecorderRef.current = mediaRecorder;

            // Collect Data
            mediaRecorder.ondataavailable = (event) => {
                if (!skipMicProcess.current && event.data.size > 0) {
                    audioChunksRef.current.push(event.data);
                }
            };

            mediaRecorder.onstop = async () => {
                stream.getTracks().forEach((track) => track.stop());
                // Skip upload if we're unmounting
                if (!skipMicProcess.current && audioChunksRef.current.length > 0) {
                    // Use the recorder's real mime type — not every browser records webm
                    // (Safari produces mp4), and mislabelling it breaks the decoder upstream.
                    const mimeType = mediaRecorder.mimeType || 'audio/webm';
                    const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
                    if (audioBlob.size > 0) {
                        await uploadAudioForTranscription(audioBlob);
                    } else {
                        resetAudioStates();
                    }
                }
            };

            mediaRecorder.start();
            console.log("🎙️ Recording Started locally.");

        } catch (micErr) {
            console.error("❌ Mic denied:", micErr);
            resetAudioStates();
        }
    }, [setActive]);

    const stopRecording = useCallback(() => {
        if (
            mediaRecorderRef.current &&
            mediaRecorderRef.current.state !== "inactive"
        ) {
            mediaRecorderRef.current.stop();
        }

        // Signal UI to stop WaveForm
        window.dispatchEvent(new Event("tadabbur-mic-stop"));
    }, []);

    const uploadAudioForTranscription = async (audioBlob: Blob) => {
        const formData = new FormData();
        // Match the extension to the actual container so the server/provider can decode it.
        const ext = audioBlob.type.includes("mp4") || audioBlob.type.includes("mpeg")
            ? "mp4"
            : audioBlob.type.includes("ogg")
                ? "ogg"
                : "webm";
        formData.append("file", audioBlob, `voice_note.${ext}`);

        try {
            console.log(`📤 Uploading audio for transcription (${audioBlob.type}, ${audioBlob.size} bytes)...`);

            // 1. Dispatch event to tell ChatPage to show loading state
            window.dispatchEvent(new Event("tadabbur-transcription-start"));
            const data = await retryOperation(async () => {
                const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/transcribe`, {
                    method: "POST",
                    body: formData,
                });

                if (!response.ok) {
                    // Surface the server's reason instead of a bare status code.
                    const detail = await response.text().catch(() => "");
                    throw new Error(`Transcription failed (${response.status}): ${detail}`);
                }

                return await response.json();
            }, 3, 800)

            const text = data.text?.trim();

            if (text) {
                console.log("✅ Transcription Received:", text);
                const event = new CustomEvent("tadabbur-stt-result", { detail: text });
                window.dispatchEvent(event);
                // Note: ChatPage will turn off loading when it receives "tadabbur-stt-result"
            } else {
                // No speech detected — clear the loading state instead of spinning forever.
                console.warn("Transcription returned no text.");
                resetAudioStates();
            }

        } catch (error) {
            console.error("Transcription Error:", error);
            // 2. Reset UI so ChatPage stops loading
            resetAudioStates();
            alert("Failed to transcribe audio.");
        }
    };


    useEffect(() => {
        if (isMicActive) {
            console.log("Starting mic");
            startRecording();
            micActive.current = true;
        } else if (!isMicActive && micActive.current) {
            console.log("Stopping mic");
            stopRecording();
            micActive.current = false;
        }
        return () => {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
                mediaRecorderRef.current.stop();
            }
        };
    }, [isMicActive, startRecording, stopRecording]);


    // clean listeners on unmount
    useEffect(() => {
        return () => {
            skipMicProcess.current = true; // Signal to skip upload

            if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
                mediaRecorderRef.current.stop(); // This will trigger onstop
            }
        };
    }, []);


    return (
        <motion.div onClick={() => {
            setActive((prev: boolean[]) => {
                const current = [...prev];
                current[2] = !current[2];
                return current;
            });
        }}
            animate={{ backgroundColor: active[2] ? "#ff000020" : "#00000000" }} whileHover={{ backgroundColor: active[2] ? "##ff000020" : "#FFFFFF1A" }}
            whileTap={{ backgroundColor: "#FFFFFF33" }} className="p-2 rounded-full cursor-pointer bg-white/5">
            <MicIcon
                className={`w-5.5 h-5.5 fill-current ${active[2] ? "text-red-600" : "text-white"
                    }`}
            />
        </motion.div>
    )
}

export default MicStoryMode