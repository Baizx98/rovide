export function connectionPrompt(
  output = '',
): 'password' | 'confirmation' | undefined {
  const tail = output.trimEnd().split('\n').at(-1) ?? '';
  if (/are you sure you want to continue connecting[^\n]*\?\s*$/i.test(tail))
    return 'confirmation';
  if (
    /(?:password|passphrase|verification code|one[- ]time password|密码|验证码)[^\n]{0,180}[:：]\s*$/i.test(
      tail,
    )
  )
    return 'password';
}
