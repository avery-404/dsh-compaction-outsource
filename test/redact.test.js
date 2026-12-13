// 遮蔽規則的測試：每一行都是「應該被遮掉」或「不該被動到」的例子。
// Tests for credential masking: each case is either "must be masked" or "must be left alone".
// 範例金鑰都是隨手編的假值 / All sample secrets below are made-up placeholders.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { redact } from '../lib/transcript.js'

const masked = [
  // [說明, 原文, 不可以再出現的片段]
  ['環境變數式的 API key', 'export OPENAI_API_KEY=abcd1234efgh5678', 'abcd1234efgh5678'],
  ['環境變數式的密碼', 'DB_PASSWORD=hunter2hunter2', 'hunter2hunter2'],
  ['JSON 欄位', '{"api_key": "abcd1234efgh5678"}', 'abcd1234efgh5678'],
  ['YAML 欄位', 'client_secret: abcd1234efgh5678', 'abcd1234efgh5678'],
  ['舊規則已涵蓋的 api_key=', 'api_key=abcd1234efgh5678', 'abcd1234efgh5678'],
  ['OpenAI／Anthropic 樣式', 'key sk-ant-abcdefghijklmnop1234', 'sk-ant-abcdefghijklmnop1234'],
  ['GitHub token', 'ghp_abcdefghijklmnopqrstuvwxyz0123', 'ghp_abcdefghijklmnopqrstuvwxyz0123'],
  ['GitHub 細粒度 token', 'github_pat_11ABCDEFG0123456789_abcdefghij', 'github_pat_11ABCDEFG0123456789_abcdefghij'],
  ['AWS access key', 'aws AKIAABCDEFGHIJKLMNOP here', 'AKIAABCDEFGHIJKLMNOP'],
  ['Google API key', 'AIzaSyA-abcdefghijklmnopqrstuvwxyz01234', 'AIzaSyA-abcdefghijklmnopqrstuvwxyz01234'],
  ['Hugging Face token', 'hf_abcdefghijklmnopqrstuvwxyz012345', 'hf_abcdefghijklmnopqrstuvwxyz012345'],
  ['Slack token', 'xoxb-1234567890-abcdefghij', 'xoxb-1234567890-abcdefghij'],
  ['JWT', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0'],
  ['Bearer', 'Authorization: Bearer abcdefghijklmnop1234', 'abcdefghijklmnop1234'],
  ['網址裡的密碼', 'postgres://admin:S3cretPass@db.local:5432/app', 'S3cretPass'],
  ['OpenSSH 私鑰', '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----', 'b3BlbnNzaC1rZXktdjEAAAAA'],
  ['被截斷的私鑰', 'x\n-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA', 'MIIEpAIBAAKCAQEA'],
]

for (const [name, input, secret] of masked) {
  test(`會遮掉：${name}`, () => {
    const out = redact(input)
    assert.ok(!out.includes(secret), `仍看得到 ${secret}：${out}`)
  })
}

test('保留變數名稱與網址帳號，只遮值', () => {
  assert.equal(redact('DB_PASSWORD=hunter2hunter2'), 'DB_PASSWORD=[redacted]')
  assert.equal(redact('postgres://admin:S3cretPass@db'), 'postgres://admin:[redacted]@db')
})

const untouched = [
  ['token 數設定', 'max_tokens: 128000000'],
  ['一般網址', 'see https://example.com/path?a=1'],
  ['作者欄位', 'author: someone-with-a-long-name'],
  ['普通句子', 'The password policy requires rotation every quarter.'],
  ['token 計數變數', 'num_tokens=123456789'],
]

for (const [name, input] of untouched) {
  test(`不會動到：${name}`, () => {
    assert.equal(redact(input), input)
  })
}
