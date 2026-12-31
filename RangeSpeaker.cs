using System.Globalization;
using System.Text.Json;

// SAPI has its own playback queue. A range cue can start while WebView2,
// VOICEVOX or VOICEPEAK is still reading the main commentary.
sealed class RangeSpeaker {
    readonly List<(object Token, string Language, string Name)> voices = new();
    dynamic? speaker;
    int current = -1;

    public string ListVoices() {
        if (voices.Count == 0) {
            foreach (string key in new[] { "Speech_OneCore", "Speech" }) {
                try {
                    dynamic category = Activator.CreateInstance(Type.GetTypeFromProgID("SAPI.SpObjectTokenCategory", true)!)!;
                    category.SetId($@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\{key}\Voices", false);
                    dynamic tokens = category.EnumerateTokens();
                    for (int i = 0; i < tokens.Count; i++) {
                        try {
                            dynamic token = tokens.Item(i);
                            string language = token.GetAttribute("Language");
                            if (!int.TryParse(language.Split(';')[0], NumberStyles.HexNumber, null, out int id)) continue;
                            string lang = CultureInfo.GetCultureInfo(id).TwoLetterISOLanguageName;
                            string name = token.GetDescription();
                            if (lang is "ja" or "en") voices.Add(((object)token, lang, name));
                        } catch (Exception) { /* Skip an unavailable or incomplete voice. */ }
                    }
                } catch (Exception) { /* A Windows installation may provide only one catalog. */ }
            }
        }
        return JsonSerializer.Serialize(new { rangeSpeakers = voices.Select((v, id) => new { id, lang = v.Language, name = v.Name }) });
    }

    public void Stop() {
        if (speaker == null) return;
        try { speaker.Speak("", 19); } catch (Exception) { speaker = null; current = -1; }
    }

    static int Pitch(JsonElement cue) =>
        cue.TryGetProperty("pitch", out var p) && p.TryGetInt32(out int n) ? Math.Clamp(n, -10, 10) : 0;

    // Plain text is never parsed as XML. A raised pitch needs one SAPI tag,
    // so the line is escaped first and only then wrapped.
    static (string Text, int Flags) Marked(string text, int pitch) =>
        pitch == 0 ? (text, 16) : ($"<pitch absmiddle=\"{pitch}\">{System.Security.SecurityElement.Escape(text)}</pitch>", 8);

    // Synthesizes one line to a 48 kHz mono WAV in memory instead of the speakers.
    public byte[]? Render(JsonElement cue) {
        if (voices.Count == 0) ListVoices();
        if (!cue.TryGetProperty("voice", out var index) || !index.TryGetInt32(out int id) || id < 0 || id >= voices.Count ||
            !cue.TryGetProperty("text", out var line) || line.ValueKind != JsonValueKind.String ||
            line.GetString() is not { Length: > 0 and <= 500 } text) return null;
        int rate = cue.TryGetProperty("rate", out var r) && r.TryGetInt32(out int n) ? Math.Clamp(n, -10, 10) : 0;
        try {
            dynamic voice = Activator.CreateInstance(Type.GetTypeFromProgID("SAPI.SpVoice", true)!)!;
            dynamic stream = Activator.CreateInstance(Type.GetTypeFromProgID("SAPI.SpMemoryStream", true)!)!;
            dynamic format = Activator.CreateInstance(Type.GetTypeFromProgID("SAPI.SpAudioFormat", true)!)!;
            format.Type = 38; // SAFT48kHz16BitMono
            stream.Format = format;
            voice.Voice = voices[id].Token;
            voice.Rate = rate;
            voice.AudioOutputStream = stream;
            var (spoken, flags) = Marked(text, Pitch(cue));
            voice.Speak(spoken, flags); // Synchronous.
            byte[] pcm = (byte[])stream.GetData();
            if (pcm.Length == 0) return null;
            using var wav = new MemoryStream(44 + pcm.Length);
            using var w = new BinaryWriter(wav);
            const int hz = 48000;
            w.Write("RIFF"u8); w.Write(36 + pcm.Length); w.Write("WAVEfmt "u8);
            w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(hz); w.Write(hz * 2); w.Write((short)2); w.Write((short)16);
            w.Write("data"u8); w.Write(pcm.Length); w.Write(pcm);
            w.Flush();
            return wav.ToArray();
        } catch (Exception) { return null; }
    }

    public bool Play(JsonElement cue) {
        if (cue.ValueKind != JsonValueKind.Object ||
            !cue.TryGetProperty("id", out var index) || !index.TryGetInt32(out int id) || id < 0 || id >= voices.Count ||
            !cue.TryGetProperty("volume", out var gain) || !gain.TryGetInt32(out int volume) || volume is < 1 or > 100 ||
            !cue.TryGetProperty("text", out var line) || line.ValueKind != JsonValueKind.String ||
            line.GetString() is not { Length: > 0 and <= 500 } text) return false;
        try {
            speaker ??= Activator.CreateInstance(Type.GetTypeFromProgID("SAPI.SpVoice", true)!)!;
            if (current != id) {
                Stop();
                speaker!.Voice = voices[id].Token;
                speaker.Rate = voices[id].Language == "ja" ? 4 : 2;
                current = id;
            }
            speaker!.Volume = volume;
            // Asynchronous, replace only the previous distance cue.
            var (spoken, flags) = Marked(text, Pitch(cue));
            speaker.Speak(spoken, 1 | 2 | flags);
            return true;
        } catch (Exception) { Stop(); speaker = null; current = -1; return false; }
    }
}
