use edge_tts_rust::{EdgeTtsClient, SpeakOptions, DEFAULT_OUTPUT_FORMAT_MP3};
use rand::seq::SliceRandom;
use serde::{Deserialize, Serialize};

const VOICES: &[&str] = &[
    "zh-CN-XiaoxiaoNeural",
    "zh-CN-XiaoyiNeural",
    "zh-CN-YunjianNeural",
];

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsRequest {
    pub text: String,
    pub voice: Option<String>,
    pub output_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsResponse {
    pub audio_path: String,
    pub voice_used: String,
    pub success: bool,
}

pub fn select_random_voice() -> &'static str {
    VOICES.choose(&mut rand::thread_rng()).unwrap()
}

pub fn select_voice(preferred: Option<&str>) -> String {
    preferred
        .filter(|v| VOICES.contains(v))
        .map(|s| s.to_string())
        .unwrap_or_else(|| select_random_voice().to_string())
}

pub async fn generate_tts_audio(text: &str, voice: &str, output_path: &str) -> anyhow::Result<String> {
    let client = EdgeTtsClient::new()?;
    
    let mut rate = "+0%".to_string();
    let mut volume = "+0%".to_string();
    
    if voice.contains("Yunjian") {
        rate = "-10%".to_string();
    }
    if !voice.contains("Xiaoxiao") {
        volume = "+40%".to_string();
    }
    
    let options = SpeakOptions {
        voice: voice.into(),
        rate,
        volume,
        // Giữ MP3: cache và frontend hiện đều dùng file .mp3. Từ 0.1.7,
        // mặc định của crate đã đổi sang WebM/Opus.
        output_format: DEFAULT_OUTPUT_FORMAT_MP3.to_string(),
        ..SpeakOptions::default()
    };
    
    let result = client.synthesize(text, options).await?;
    
    if result.audio.is_empty() {
        anyhow::bail!("edge-tts generated an empty audio file");
    }
    
    tokio::fs::write(output_path, &result.audio).await?;
    
    Ok(output_path.to_string())
}

#[allow(dead_code)]
fn sanitize_filename(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
        .take(50)
        .collect()
}

pub fn get_available_voices() -> Vec<String> {
    VOICES.iter().map(|&s| s.to_string()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_select_random_voice_returns_valid_voice() {
        let voice = select_random_voice();
        assert!(VOICES.contains(&voice));
    }

    #[test]
    fn test_select_voice_with_valid_preference() {
        let voice = select_voice(Some("zh-CN-XiaoxiaoNeural"));
        assert_eq!(voice, "zh-CN-XiaoxiaoNeural".to_string());
    }

    #[test]
    fn test_select_voice_with_invalid_preference() {
        let voice = select_voice(Some("invalid-voice"));
        assert!(VOICES.contains(&voice.as_str()));
    }

    #[test]
    fn test_get_available_voices_count() {
        let voices = get_available_voices();
        assert_eq!(voices.len(), 3);
    }

    #[tokio::test]
    #[ignore = "requires network access to Microsoft Edge TTS"]
    async fn live_generate_mp3_audio() {
        let path = std::env::temp_dir().join(format!(
            "hoan_tts_live_{}.mp3",
            std::process::id()
        ));
        let path_str = path.to_string_lossy().to_string();

        generate_tts_audio("你好，世界", "zh-CN-XiaoxiaoNeural", &path_str)
            .await
            .expect("live Edge TTS synthesis failed");

        let bytes = std::fs::read(&path).expect("audio file missing");
        let _ = std::fs::remove_file(&path);

        assert!(bytes.len() > 1000, "audio too small: {} bytes", bytes.len());
        let is_mp3 = bytes.starts_with(b"ID3")
            || (bytes.len() > 1 && bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0);
        assert!(
            is_mp3,
            "expected MP3 audio, got header {:?}",
            &bytes[..4.min(bytes.len())]
        );
    }
}
