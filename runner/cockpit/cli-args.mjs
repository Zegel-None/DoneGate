// 零依赖 CLI 参数解析器：支持布尔标志、原始值标志、逗号累积列表标志与上下文覆盖判断

function consumeLongFlag(flags, argv, idx, opts) {
  const k = argv[idx].slice(2);
  const nextTok = argv[idx + 1];
  const { booleanFlags, rawValueFlags, listFlags, isValuedFlag } = opts;
  if (rawValueFlags?.has(k) && nextTok !== undefined) {
    flags[k] = nextTok;
    return idx + 1;
  }
  const valuedOverride = Boolean(isValuedFlag && isValuedFlag(k, argv, idx, nextTok));
  if (booleanFlags?.has(k) && !valuedOverride) {
    flags[k] = true;
    return idx;
  }
  if (nextTok === undefined || nextTok.startsWith('--')) {
    flags[k] = true;
    return idx;
  }
  flags[k] = (listFlags?.has(k) && flags[k]) ? `${flags[k]},${nextTok}` : nextTok;
  return idx + 1;
}

export function parseCliArgs(argv, opts = {}) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a === '-h') {
      flags.help = true;
    } else if (a.startsWith('--')) {
      i = consumeLongFlag(flags, argv, i, opts);
    } else {
      pos.push(a);
    }
  }
  return { flags, pos };
}
