pub fn without_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes)
}
pub fn decode<'a>(bytes: &'a [u8], source: &str) -> Result<&'a str, String> {
    std::str::from_utf8(without_bom(bytes))
        .map_err(|_| format!("{source}不是 UTF-8，请转换为 UTF-8 后重试"))
}
pub fn preview(bytes: &[u8]) -> Result<&str, String> {
    if bytes.starts_with(b"\xff\xfe")
        || bytes.starts_with(b"\xfe\xff")
        || bytes.starts_with(b"\0\0\xfe\xff")
    {
        return Err("文件为 UTF-16/32，请转换为 UTF-8 后重试".into());
    }
    let text = decode(bytes, "文件")?;
    if text.contains('\0') {
        return Err("二进制文件不支持文本预览".into());
    }
    Ok(text)
}
pub fn prompt_matches(bytes: &[u8], prompt: &str) -> bool {
    let end = bytes
        .iter()
        .rposition(|b| !b.is_ascii_whitespace())
        .map_or(0, |i| i + 1);
    bytes[..end].ends_with(prompt.as_bytes())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn utf8_roundtrips_non_ascii_and_bom() {
        let text = "中文🙂\r\n变量=值";
        assert_eq!(preview(text.as_bytes()).unwrap(), text);
        let mut bom = b"\xef\xbb\xbf".to_vec();
        bom.extend_from_slice(text.as_bytes());
        assert_eq!(preview(&bom).unwrap(), text);
        assert_eq!(decode(&bom, "配置").unwrap(), text);
    }
    #[test]
    fn rejects_non_utf8_and_binary_without_replacement() {
        for bytes in [
            &b"\xff\xfeh\0i\0"[..],
            &b"\xc4\xe3\xba\xc3"[..],
            &b"hello\0world"[..],
        ] {
            assert!(preview(bytes).is_err());
        }
        assert!(decode(b"\xff", "配置").is_err());
    }
    #[test]
    fn password_prompt_can_span_utf8_boundaries() {
        let prompt = "用户@server's password:";
        let mut bytes = Vec::new();
        for chunk in prompt.as_bytes().chunks(2) {
            bytes.extend_from_slice(chunk);
        }
        bytes.extend_from_slice(b" \r\n");
        assert!(prompt_matches(&bytes, prompt));
        assert!(!prompt_matches(&bytes, "other@server's password:"));
    }
}
