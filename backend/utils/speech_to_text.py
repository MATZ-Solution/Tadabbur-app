import os
import httpx
import logging

DEFAULT_GROQ_AUDIO_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
# Groq serves the full Whisper large v3 family. "turbo" is the fast/cheap default;
# swap to "whisper-large-v3" via GROQ_STT_MODEL if accuracy matters more than latency.
DEFAULT_GROQ_STT_MODEL = "whisper-large-v3-turbo"

logger = logging.getLogger(__name__)


class TranscriptionError(Exception):
    """Raised when the speech-to-text provider could not transcribe the audio."""


class SpeechToTextEngine:
    """
    A simple client to upload audio files to Groq for Whisper transcription.
    """

    def __init__(self):
        # Read at construction so .env is already loaded by the caller, and allow
        # the host/model to be overridden without a code change.
        self.api_key = os.getenv("GROQ_AI_API_KEY")
        self.url = os.getenv("GROQ_AUDIO_URL", DEFAULT_GROQ_AUDIO_URL)
        self.model = os.getenv("GROQ_STT_MODEL", DEFAULT_GROQ_STT_MODEL)

    async def transcribe(self, file_path: str, language: str = "en") -> str:
        """
        Uploads an audio file to Groq and returns the transcribed text.

        Raises TranscriptionError if the provider call fails, so the caller can
        surface a real error instead of an empty transcript.
        """
        if not self.api_key:
            logger.error("Groq API Key is missing.")
            raise TranscriptionError("Speech-to-text API key is not configured.")

        headers = {
            "Authorization": f"Bearer {self.api_key}",
        }

        data = {
            "model": self.model,
            "response_format": "json",
            "temperature": "0.0",
        }

        if language:
            data["language"] = language

        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                with open(file_path, "rb") as f:
                    # Send the real filename so the provider can pick a decoder
                    # from the container extension.
                    files = {"file": (os.path.basename(file_path), f)}

                    logger.info(f"📤 Uploading {file_path} to Groq...")
                    logger.info(f"URL: {self.url}, Model: {self.model}")
                    response = await client.post(
                        self.url, headers=headers, data=data, files=files, timeout=60.0
                    )

                if response.status_code == 200:
                    result = response.json()
                    text = result.get("text", "")
                    logger.info("✅ Transcription complete.")
                    return text.strip()
                else:
                    error_msg = f"Groq API Error {response.status_code}: {response.text}"
                    logger.error(error_msg)
                    raise TranscriptionError(error_msg)

        except TranscriptionError:
            raise
        except Exception as e:
            logger.exception(f"❌ Transcription failed: {e}")
            raise TranscriptionError(str(e)) from e
