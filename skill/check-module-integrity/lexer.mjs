// 零依赖 JS/ESM 模块词法扫描原语（伴生子模块：剥离注释、字符串、模板与正则，供 check-module-integrity 提取导入导出）
const cmiIsIdentStart = (ch) => /[A-Za-z_$]/.test(ch);
const cmiIsIdentPart = (ch) => /[A-Za-z0-9_$]/.test(ch);

function cmiSkipComment(source, start, next) {
  let i = start + 2;
  if (next === '/') {
    while (i < source.length && source[i] !== '\n') i++;
    return i;
  }
  while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
  return i + 2;
}

function cmiReadStringToken(source, start, tokens) {
  const q = source[start];
  let val = '';
  let i = start + 1;
  while (i < source.length && source[i] !== q) {
    if (source[i] === '\\') {
      val += source.slice(i + 1, i + 2);
      i += 2;
      continue;
    }
    val += source[i++];
  }
  tokens.push({ type: 'string', value: val });
  return i + 1;
}

function cmiSkipSimpleQuoted(source, start) {
  const sq = source[start];
  let i = start + 1;
  while (i < source.length && source[i] !== sq) {
    i += source[i] === '\\' ? 2 : 1;
  }
  return i + 1;
}

function cmiSkipInlineRegex(source, start) {
  let i = start + 1;
  let inCls = false;
  while (i < source.length && source[i] !== '\n') {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (source[i] === '[') inCls = true;
    else if (source[i] === ']') inCls = false;
    else if (source[i] === '/' && !inCls) return i + 1;
    i++;
  }
  return i;
}

function cmiSkipTemplateExpr(source, start) {
  let i = start;
  let depth = 1;
  let prevSig = '{';
  while (i < source.length && depth > 0) {
    const tc = source[i];
    if (tc === "'" || tc === '"' || tc === '`') {
      i = cmiSkipSimpleQuoted(source, i);
      prevSig = tc;
      continue;
    }
    if (tc === '/' && /[=([,:!&|?;{]/.test(prevSig) && source[i + 1] !== '/' && source[i + 1] !== '*') {
      i = cmiSkipInlineRegex(source, i);
      prevSig = '/';
      continue;
    }
    if (tc === '{') depth++;
    else if (tc === '}') depth--;
    if (!/\s/.test(tc)) prevSig = tc;
    i++;
  }
  return i;
}

function cmiReadTemplateToken(source, start, tokens) {
  let i = start + 1;
  while (i < source.length && source[i] !== '`') {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (source[i] === '$' && source[i + 1] === '{') {
      i = cmiSkipTemplateExpr(source, i + 2);
      continue;
    }
    i++;
  }
  tokens.push({ type: 'template', value: '' });
  return i + 1;
}

function cmiCanStartRegex(prev) {
  if (!prev) return true;
  if (prev.type === 'punct' && /[=([,:!&|?;{}]/.test(prev.value)) return true;
  return prev.type === 'ident' && /^(?:return|throw|case|typeof|void|delete|in|of)$/.test(prev.value);
}

function cmiReadRegexToken(source, start, tokens) {
  let i = start + 1;
  let inClass = false;
  while (i < source.length && source[i] !== '\n') {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (source[i] === '[') inClass = true;
    else if (source[i] === ']') inClass = false;
    else if (source[i] === '/' && !inClass) {
      i++;
      while (i < source.length && /[a-z]/i.test(source[i])) i++;
      break;
    }
    i++;
  }
  tokens.push({ type: 'regex', value: '' });
  return i;
}

function cmiReadIdentToken(source, start, tokens) {
  let i = start;
  let id = '';
  while (i < source.length && cmiIsIdentPart(source[i])) id += source[i++];
  tokens.push({ type: 'ident', value: id });
  return i;
}

function cmiStepToken(source, i, tokens) {
  const ch = source[i];
  const next = source[i + 1] || '';
  if (/\s/.test(ch)) return i + 1;
  if (ch === '/' && (next === '/' || next === '*')) return cmiSkipComment(source, i, next);
  if (ch === "'" || ch === '"') return cmiReadStringToken(source, i, tokens);
  if (ch === '`') return cmiReadTemplateToken(source, i, tokens);
  if (ch === '/' && cmiCanStartRegex(tokens[tokens.length - 1])) return cmiReadRegexToken(source, i, tokens);
  if (cmiIsIdentStart(ch)) return cmiReadIdentToken(source, i, tokens);
  tokens.push({ type: 'punct', value: ch });
  return i + 1;
}

export function scanJsModuleTokens(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) i = cmiStepToken(source, i, tokens);
  return tokens;
}
