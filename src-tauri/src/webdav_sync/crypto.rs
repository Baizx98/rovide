use ring::{
    aead, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};
use std::num::NonZeroU32;
use zeroize::Zeroizing;

const ITERATIONS: u32 = 600_000;
const AAD: &[u8] = b"rovide:webdav:vault:v1";
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    format: String,
    version: u32,
    iterations: u32,
    salt: Vec<u8>,
    nonce: Vec<u8>,
    ciphertext: Vec<u8>,
}
fn key(phrase: &str, salt: &[u8]) -> Result<aead::LessSafeKey, String> {
    if phrase.chars().count() < 12 || phrase.len() > 1024 {
        return Err("同步加密口令需至少 12 个字符，最多 1024 字节".into());
    }
    let mut derived = Zeroizing::new([0u8; 32]);
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(ITERATIONS).unwrap(),
        salt,
        phrase.as_bytes(),
        derived.as_mut(),
    );
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, derived.as_ref())
        .map_err(|_| "无法创建同步加密密钥")?;
    Ok(aead::LessSafeKey::new(key))
}
pub(super) fn seal(bytes: &[u8], phrase: &str) -> Result<Vec<u8>, String> {
    let rng = SystemRandom::new();
    let mut salt = [0; 16];
    let mut nonce = [0; 12];
    rng.fill(&mut salt)
        .and_then(|_| rng.fill(&mut nonce))
        .map_err(|_| "无法生成加密随机数")?;
    let mut ciphertext = bytes.to_vec();
    key(phrase, &salt)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(AAD),
            &mut ciphertext,
        )
        .map_err(|_| "同步数据加密失败")?;
    serde_json::to_vec(&Envelope {
        format: "rovide-vault".into(),
        version: 1,
        iterations: ITERATIONS,
        salt: salt.to_vec(),
        nonce: nonce.to_vec(),
        ciphertext,
    })
    .map_err(|_| "无法编码加密数据".into())
}
pub(super) fn open(bytes: &[u8], phrase: &str) -> Result<Zeroizing<Vec<u8>>, String> {
    if bytes.len() > 64 * 1024 * 1024 {
        return Err("云端同步文件过大".into());
    }
    let envelope: Envelope =
        serde_json::from_slice(bytes).map_err(|_| "云端文件不是有效的 Rovide 加密快照")?;
    if envelope.format != "rovide-vault"
        || envelope.version != 1
        || envelope.iterations != ITERATIONS
        || envelope.salt.len() != 16
        || envelope.nonce.len() != 12
    {
        return Err("不支持的同步格式或加密参数".into());
    }
    let nonce: [u8; 12] = envelope.nonce.try_into().map_err(|_| "无效加密 nonce")?;
    let mut plaintext = Zeroizing::new(envelope.ciphertext);
    let len = key(phrase, &envelope.salt)?
        .open_in_place(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(AAD),
            &mut plaintext,
        )
        .map_err(|_| "同步口令不正确，或云端快照已损坏；本地数据未修改")?
        .len();
    plaintext.truncate(len);
    Ok(plaintext)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_android_encrypted_host() {
        use super::super::data::{validate, Snapshot};
        let envelope = include_bytes!("../../../fixtures/android-vault-v1.json");
        let phrase = "跨端测试-fixture-v1";
        let bytes = open(envelope, phrase).unwrap();
        let snapshot: Snapshot = serde_json::from_slice(&bytes).unwrap();
        validate(&snapshot).unwrap();
        let host = &snapshot.records["host:11111111-2222-4333-8444-555555555555"];
        assert_eq!(host.name, "工作站");
        assert_eq!(host.value["host"]["port"], 2222);
        if std::env::var("ROVIDE_GENERATE_FIXTURE").as_deref() == Ok("1") {
            let data = serde_json::to_vec(&snapshot).unwrap();
            std::fs::write(
                "../fixtures/windows-vault-v1.json",
                seal(&data, phrase).unwrap(),
            )
            .unwrap();
        }
    }
    #[test]
    fn encrypted_snapshot_authenticates_the_password_and_content() {
        let plain = b"PRIVATE KEY fixture";
        let bytes = seal(plain, "correct-sync-passphrase").unwrap();
        assert!(!String::from_utf8_lossy(&bytes).contains("PRIVATE KEY"));
        assert_eq!(&**open(&bytes, "correct-sync-passphrase").unwrap(), plain);
        assert!(open(&bytes, "wrong-sync-passphrase").is_err());
        let mut corrupt: Envelope = serde_json::from_slice(&bytes).unwrap();
        corrupt.ciphertext[0] ^= 1;
        assert!(open(
            &serde_json::to_vec(&corrupt).unwrap(),
            "correct-sync-passphrase"
        )
        .is_err());
    }
}
