// Exercise the same inputs through core QA, the free checker, CLI and checked import.
// Each row is [source, translation, missing requirements in the API response format].
export const placeholderCases = [
  ['Hello {{ name }}', '안녕하세요', ['{{name}}']],
  ['Hello {{name}}', '안녕하세요 {{ name }}', []],
  ['Hello {{name}}', '안녕하세요 {name}', ['{{name}}']],
  ['Hello {name}', '안녕하세요 {{name}}', ['name']],
  ['{{name}} {name}', '{{ name }}', ['name']],
  ['{{name}} {name}', '{name}', ['{{name}}']],
  ['{{name}} {name}', '{name} {{ name }}', []],
  ['{{- user.name}}', '{{ user.name }}', []],
  ['Hi {{user.name}}', 'Hi {{user.id}}', ['{{user.name}}']],
  ['{{user.name}}', 'Hello', ['{{user.name}}']],
  ['{{price, number}}', '{{ price }}', []],
  ['{{price}}', '{{ price, number(minimumFractionDigits: 2) }}', []],
  ['{{price}}', '{{price, number}}', []],
  ['{{- name}}', 'Hello', ['{{name}}']],
  ['{{user}} {{user}}', '{{user}}', []],
  ['{{ name }} {{name}}', '{{Name}}', ['{{name}}']],
  ['Start with {planName}', '{planName}{planName|으로/로} 시작하기', []],
  ['Start with {planName}', '{planName|으로/로} 시작하기', ['planName']],
  ['{count} files', '{count|one:# file/other:# files}', []],
] as const;
