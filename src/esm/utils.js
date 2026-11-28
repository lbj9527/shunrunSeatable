// 页面内统一使用的数字格式化（最多 6 位小数，与经典模式保持一致）
export const formatNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });

// 按列名查找元数据列
export function getColumnByName(columnName, columns) {
  if (!Array.isArray(columns) || !columnName) return null;
  return columns.find(column => column.name === columnName);
}

// 读取某列在行中的原始值
export function getColumnValue(row, metadata, columnName) {
  const col = getColumnByName(columnName, metadata);
  return col ? row[col.key] : undefined;
}

// 将任意单元格值转为展示文本，支持单选项与对象/数组结构
export function columnText(value, col) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(v => columnText(v, col)).filter(Boolean).join('、');
  if (typeof value === 'object') return columnText(value.display_value ?? value.name ?? value.value ?? '', col);
  if (col && col.type === 'single-select') return col.data?.options?.find(o => o.id === value)?.name ?? String(value);
  return String(value);
}

// 将单元格值解析为数字（数组求和，无法解析返回 null）
export function numberValue(v) {
  if (Array.isArray(v)) {
    const values = v.map(numberValue).filter(x => x !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  }
  if (v && typeof v === 'object') return numberValue(v.value ?? v.display_value);
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const s = String(v).trim().replace(/,/g, '');
  return s && Number.isFinite(Number(s)) ? Number(s) : null;
}

// 解析“报工入库”关联列中的已打数量，任意一项无法解析则整体判定为无效
export function reportedQuantity(raw) {
  if (Array.isArray(raw)) {
    if (!raw.length) return null;
    let total = 0;
    for (const item of raw) {
      const n = reportedQuantity(item);
      if (n === null) return null;
      total += n;
    }
    return Number.isFinite(total) ? total : null;
  }
  if (raw && typeof raw === 'object') return reportedQuantity(raw.value ?? raw.display_value);
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : null;
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!/^\+?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

// 取交货期的日历日期，以看板本地时间的零点为截止点
export function productionDeadline(raw) {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[ T])/.exec(String(raw ?? '').trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date.getTime()
    : null;
}

// 每小时产量：关联公式可能返回单值数组；多个产量值不能擅自相加
export function hourlyValue(raw) {
  if (Array.isArray(raw)) return raw.length === 1 ? hourlyValue(raw[0]) : null;
  if (raw && typeof raw === 'object') return hourlyValue(raw.value ?? raw.display_value);
  return numberValue(raw);
}

// 将分钟数格式化为「X 小时 Y 分钟」
export function formatMinutes(minutes) {
  if (minutes < 1) return '不足 1 分钟';
  const h = Math.floor(minutes / 60);
  const m = Math.floor(minutes % 60);
  return (h ? h + ' 小时' : '') + (h && m ? ' ' : '') + (m ? m + ' 分钟' : '');
}

// 校验“最近 N 个月”输入是否合法
export function validMonthInput(raw) {
  return /^[0-9]+$/.test(raw) && Number.isSafeInteger(Number(raw));
}

// 计算“最近 n 个月”的起始时间戳；n 过大时返回 -Infinity 表示不设下界
export function monthStart(today, n) {
  if (n > 4000000) return -Infinity;
  const start = new Date(today);
  const day = start.getDate();
  start.setHours(0, 0, 0, 0);
  start.setDate(1);
  start.setMonth(start.getMonth() - n);
  if (!Number.isFinite(start.getTime())) return -Infinity;
  const lastDay = new Date(start);
  lastDay.setMonth(lastDay.getMonth() + 1, 0);
  start.setDate(Math.min(day, lastDay.getDate()));
  return start.getTime();
}
