"""Generate French speech locally with an independently downloaded Piper model."""
import sys
import wave

try:
    from piper_tts import PiperVoice, SynthesisConfig
except ImportError:
    from piper import PiperVoice, SynthesisConfig

model, output, text = sys.argv[1:]
voice = PiperVoice.load(model)
config = SynthesisConfig(length_scale=1.04)
with wave.open(output, "wb") as wav_file:
    voice.synthesize_wav(text, wav_file, syn_config=config)
