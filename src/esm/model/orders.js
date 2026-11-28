import { FIELDS, COLUMN_NAMES, CARD_SPECS } from '../constants';
import {
  getColumnByName,
  getColumnValue,
  columnText,
  numberValue,
  reportedQuantity,
  productionDeadline,
  hourlyValue,
  formatMinutes,
  formatNumber,
} from '../utils';

/**
 * 订单数据模型：把原始行规范化为条目，并提供筛选、统计与生产预估等纯计算。
 */
export default class OrdersModel {
  constructor() {
    this.entries = [];
  }

  /**
   * 用原始行与字段元数据构建条目。
   * 缺少必需字段时抛出 Error('columns')，由调用方转换为界面提示。
   */
  setOrders(rawRows, metadata) {
    const cols = FIELDS.map(name => getColumnByName(name, metadata));
    const reportColumn = getColumnByName(COLUMN_NAMES.REPORT, metadata);
    const categoryColumn = getColumnByName(COLUMN_NAMES.CATEGORY, metadata);
    const hasCore = [COLUMN_NAMES.ORDER_DATE, COLUMN_NAMES.ORDER_NO]
      .every(name => getColumnByName(name, metadata));

    if (cols.some(c => !c) || !reportColumn || !categoryColumn || !hasCore) {
      throw new Error('columns');
    }

    // 产品名称（FIELDS 索引 1）为空的行不展示
    this.entries = rawRows
      .map(row => this.createEntry(row, metadata, cols, categoryColumn))
      .filter(entry => entry.cells[1].trim() !== '');
    this.sort();
  }

  createEntry(row, metadata, cols, categoryColumn) {
    const rawDate = getColumnValue(row, metadata, COLUMN_NAMES.ORDER_DATE);
    const timestamp = typeof rawDate === 'number'
      ? rawDate
      : Date.parse(String(rawDate ?? '').trim().replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T'));

    const reports = getColumnValue(row, metadata, COLUMN_NAMES.REPORT);
    const noReports = reports == null
      || (Array.isArray(reports) && reports.length === 0)
      || (typeof reports === 'string' && reports.trim() === '');

    const cells = FIELDS.map((name, i) => {
      const v = getColumnValue(row, metadata, name);
      if (name === '已打数量') return noReports ? 0 : reportedQuantity(v);
      return i >= 4 ? numberValue(v) : columnText(v, cols[i]);
    });

    // 订单状态仅按数量判定：已打数量 >= 计划数量 视为已完成
    const plan = cells[4];
    const made = cells[6];
    const completed = plan !== null && plan >= 0 && made !== null && made >= plan;

    return {
      timestamp: Number.isFinite(timestamp) ? timestamp : null,
      orderNo: String(getColumnValue(row, metadata, COLUMN_NAMES.ORDER_NO) ?? ''),
      category: columnText(getColumnValue(row, metadata, COLUMN_NAMES.CATEGORY), categoryColumn),
      cells,
      status: completed ? '已完成' : '未完成',
      completed,
      deadline: productionDeadline(getColumnValue(row, metadata, COLUMN_NAMES.DELIVERY_DATE)),
      hourly: hourlyValue(getColumnValue(row, metadata, COLUMN_NAMES.HOURLY_OUTPUT)),
    };
  }

  sort() {
    this.entries.sort((a, b) => {
      if (a.timestamp === b.timestamp) return 0;
      if (a.timestamp === null) return 1;
      if (b.timestamp === null) return -1;
      return b.timestamp - a.timestamp;
    });
  }

  getEntries() {
    return this.entries;
  }

  isEmpty() {
    return this.entries.length === 0;
  }

  // 去重后的订单状态集合（按数量派生）
  getStatuses() {
    return [...new Set(this.entries.map(e => e.status).filter(Boolean))];
  }

  /**
   * 按筛选条件过滤条目。
   * @param {object} criteria search/status/category 为文本筛选；
   *   monthStart（可为 null 表示不限）、monthEnd、dayStart（可为 null）、dayEnd 为时间区间。
   */
  filter({ search, status, category, monthStart, monthEnd, dayStart, dayEnd }) {
    const q = (search || '').trim().toLocaleLowerCase();

    return this.entries.filter(({ orderNo, category: cat, cells, status: entryStatus, timestamp }) =>
      (dayStart === null || (timestamp !== null && timestamp >= dayStart && timestamp < dayEnd)) &&
      (monthStart === null || (timestamp !== null && timestamp >= monthStart && timestamp < monthEnd)) &&
      (!category || cat.split('、').some(type => type.trim() === category)) &&
      (!status || entryStatus === status) &&
      (!q || orderNo.toLocaleLowerCase().includes(q) || (cells[1] || '').toLocaleLowerCase().includes(q))
    );
  }

  // 汇总各统计卡片：已完成 / 全部，数量与订单数
  computeStats(filtered) {
    const sums = CARD_SPECS.map(() => ({ orders: 0, done: 0, quantity: 0, doneQuantity: 0 }));

    for (const { category, cells, completed } of filtered) {
      const types = category.split('、').map(t => t.trim());
      const quantity = cells[4] ?? 0;

      CARD_SPECS.forEach((card, i) => {
        if (card.types.length && !card.types.some(t => types.includes(t))) return;
        const sum = sums[i];
        sum.orders++;
        sum.quantity += quantity;
        if (completed) {
          sum.done++;
          sum.doneQuantity += quantity;
        }
      });
    }

    const pair = (a, b) => formatNumber.format(a) + ' / ' + formatNumber.format(b);

    return CARD_SPECS.map((card, i) => {
      const sum = sums[i];
      return {
        count: '订单 ' + pair(sum.done, sum.orders),
        value: card.types.length ? pair(sum.doneQuantity, sum.quantity) : pair(sum.done, sum.orders),
      };
    });
  }

  /**
   * 生产预估：返回 { label, detail, style, title }，由界面层渲染。
   * 按两班倒估算，每班 12 小时，产量按 11 小时折算。
   */
  forecast(entry, now) {
    const { cells, deadline, hourly, completed } = entry;
    const plan = cells[4];
    const made = cells[6];
    const make = (label, detail, style = '', title = '') => ({ label, detail, style, title });

    if (made === null) return make('无法估算', '请核对已打数量');
    if (completed) {
      return make('已完成', '', 'on-track');
    }
    if (plan === null || plan < 0) return make('无法估算', '请核对计划数量');
    if (deadline === null) return make('无法估算', '请核对交货期');

    const cutoff = new Date(deadline).toLocaleDateString('zh-CN') + ' 00:00';
    const baseTitle = '生产截止：' + cutoff + '（本地时间）';
    if (now >= deadline) return make('严重超时', '已到生产截止时间', 'behind', baseTitle);
    if (hourly === null || hourly <= 0) {
      return make('无法估算', '需有唯一且大于 0 的每小时产量', '', baseTitle);
    }

    const perShift = hourly * 11;
    const neededHours = (plan - made) / perShift * 12;
    const balanceMinutes = ((deadline - now) / 3600000 - neededHours) * 60;
    const title = baseTitle + '；单班预计 ' + formatNumber.format(perShift) + ' 件，剩余 '
      + formatNumber.format(plan - made) + ' 件。按班内平均产量估算，不含排队时间。';

    if (balanceMinutes === 0) return make('预计来得及', '刚好到截止时间', 'ontime', title);
    return balanceMinutes > 0
      ? make('预计来得及', '富余 ' + formatMinutes(balanceMinutes), 'ontime', title)
      : make('预计来不及', '延期' + formatMinutes(-balanceMinutes), 'behind', title);
  }
}
