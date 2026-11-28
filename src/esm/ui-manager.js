import { CARD_SPECS, TABLE_COLUMNS, NUMERIC_COLUMNS, REQUIRED_COLUMNS } from './constants';
import { formatNumber } from './utils';

const createNode = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text !== undefined && text !== null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};

const dayFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });

// 将时间戳格式化为 YYYY-MM-DD（交货日期展示）
const isoDay = ts => {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * 界面层：负责所有 DOM 渲染与交互元件状态，不含业务计算。
 */
export default class UIManager {
  constructor() {
    const $ = id => document.getElementById(id);
    this.el = {
      stats: $('stats'),
      statsToggle: $('statsToggle'),
      head: $('head'),
      orders: $('orders'),
      notice: $('notice'),
      count: $('count'),
      page: $('page'),
      prev: $('prev'),
      next: $('next'),
      status: $('status'),
      categoryFilter: $('categoryFilter'),
      search: $('search'),
      orderDate: $('orderDate'),
      chosenDate: $('chosenDate'),
      clearDate: $('clearDate'),
      months: $('months'),
      monthError: $('monthError'),
      monthHelp: $('monthHelp'),
      columnButton: $('columnButton'),
      columnDialog: $('columnDialog'),
      columnOptions: $('columnOptions'),
      columnHint: $('columnHint'),
      refresh: $('refresh'),
      stamp: $('stamp'),
    };

    this.columnNames = [...TABLE_COLUMNS];
    this.cards = [];
    this.hiddenColumns = new Set();
    this.statPeriodEl = null;
    this.columnStorageKey = '';
    this.fitFrame = 0;
    this.statWidths = new WeakMap();
    this.statObserver = null;
    this.scheduleStatFit = this.scheduleStatFit.bind(this);
  }

  // ---------- 表头与统计卡片 ----------

  buildTableHead() {
    const head = this.el.head;
    head.replaceChildren();
    for (const name of this.columnNames) {
      const th = createNode('th', name, NUMERIC_COLUMNS.has(name) ? 'num' : '');
      if (name === '生产预估') {
        th.title = '按两班倒估算：每班 12 小时，产量按 11 小时折算；截止到交货日当天 00:00。';
      }
      head.append(th);
    }
  }

  buildStatsCards() {
    const stats = this.el.stats;
    stats.replaceChildren();

    this.cards = CARD_SPECS.map(({ title, types }) => {
      const box = createNode('div', '', 'stat');
      const head = createNode('div', '', 'stat-head');
      const name = createNode('span', title, 'stat-name');

      if (types.length === 0) {
        const period = createNode('small', '', 'stat-period');
        period.id = 'orderStatPeriod';
        period.hidden = true;
        name.append(period);
      }
      head.append(name);

      let count = null;
      if (types.length) {
        count = createNode('span', '订单 —', 'stat-count');
        count.title = '已完成订单个数 / 订单总个数';
        head.append(count);
      }

      const value = createNode('strong', '—');
      const caption = types.length ? '已完成订单数量合计 / 数量合计' : '已完成订单数 / 订单总数';
      box.append(head, value, createNode('div', caption, 'stat-caption'));
      if (types.length) box.title = '统计类别：' + types.join('、');
      stats.append(box);

      return { types, count, value };
    });

    this.statPeriodEl = document.getElementById('orderStatPeriod');
    this.setupStatFit();
  }

  // 卡片数值超出宽度时自动缩小字号，数据变短或变宽时恢复默认字号
  setupStatFit() {
    if (this.statObserver) this.statObserver.disconnect();

    this.statObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        const width = entry.contentRect.width;
        if (this.statWidths.get(entry.target) === width) continue;
        this.statWidths.set(entry.target, width);
        this.scheduleStatFit();
      }
    });
    for (const { value } of this.cards) this.statObserver.observe(value);

    window.addEventListener('resize', this.scheduleStatFit);
    if (document.fonts) document.fonts.ready.then(this.scheduleStatFit);
  }

  scheduleStatFit() {
    if (this.fitFrame) return;
    this.fitFrame = requestAnimationFrame(() => {
      this.fitFrame = 0;
      const range = document.createRange();
      for (const { value } of this.cards) {
        value.style.removeProperty('font-size');
        const available = value.getBoundingClientRect().width;
        if (available <= 0) continue;
        range.selectNodeContents(value);
        if (range.getBoundingClientRect().width <= available) continue;

        const base = parseFloat(getComputedStyle(value).fontSize);
        let low = 0;
        let high = base;
        for (let i = 0; i < 10; i++) {
          const mid = (low + high) / 2;
          value.style.fontSize = mid + 'px';
          if (range.getBoundingClientRect().width <= available) low = mid;
          else high = mid;
        }
        value.style.fontSize = low + 'px';
      }
    });
  }

  renderStats(stats) {
    this.cards.forEach((card, i) => {
      const data = stats[i];
      if (!data) return;
      card.value.textContent = data.value;
      if (card.count) card.count.textContent = data.count;
    });
    this.scheduleStatFit();
  }

  clearStats() {
    for (const { count, value } of this.cards) {
      value.textContent = '—';
      if (count) count.textContent = '订单 —';
    }
    this.scheduleStatFit();
  }

  // 折叠 / 展开顶部统计卡片区域
  setStatsCollapsed(collapsed) {
    this.el.stats.hidden = collapsed;
    this.el.statsToggle.setAttribute('aria-expanded', String(!collapsed));
    this.el.statsToggle.textContent = collapsed ? '展开统计' : '收起统计';
    if (!collapsed) this.scheduleStatFit();
  }

  updateOrderStatPeriod(monthCount, orderDateValue) {
    const period = this.statPeriodEl;
    if (!period) return;
    period.textContent = orderDateValue
      ? orderDateValue.split('-').slice(1).join('/')
      : (monthCount > 0 ? '最近' + monthCount + '个月' : '');
    period.hidden = !period.textContent;
  }

  // ---------- 订单明细表 ----------

  renderStatusOptions(statuses, selected) {
    const select = this.el.status;
    const set = new Set(statuses);
    if (selected) set.add(selected);

    select.replaceChildren(new Option('全部状态', ''));
    [...set].sort((a, b) => a.localeCompare(b, 'zh-CN')).forEach(s => select.add(new Option(s, s)));
    select.value = selected;
  }

  /**
   * 渲染当前页条目，按下单日期倒序分组。
   * @param {Array} items 当前页条目
   * @param {number} now 当前时间戳
   * @param {(entry:object, now:number)=>object} forecastOf 生产预估计算函数
   */
  renderTable(items, now, forecastOf) {
    const table = this.el.orders;
    while (table.tBodies.length) table.tBodies[0].remove();

    let previousDay = null;
    let group = null;

    for (const entry of items) {
      const day = entry.timestamp === null ? '无有效下单日期' : dayFormat.format(entry.timestamp);
      if (day !== previousDay) {
        const body = table.createTBody();
        group = body;
        const heading = body.insertRow();
        heading.className = 'date-group';
        const label = createNode('th');
        label.scope = 'rowgroup';
        label.colSpan = this.columnNames.length;
        label.title = '折叠 / 展开该日期的订单';

        const toggle = createNode('button', '▾', 'group-toggle');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', 'true');

        label.onclick = () => {
          const collapsed = body.classList.toggle('collapsed');
          toggle.textContent = collapsed ? '▸' : '▾';
          toggle.setAttribute('aria-expanded', String(!collapsed));
        };

        label.append(toggle, createNode('span', day));
        heading.append(label);
        previousDay = day;
      }

      const tr = createNode('tr');
      tr.append(createNode('td', entry.orderNo || '—'), createNode('td', entry.category || '—'));

      entry.cells.forEach((v, i) => {
        if (i === 2 || i === 3 || i === 6) return;

        const display = i === 1
          ? entry.cells.slice(1, 4).map(part => part.trim() || '—').join('/')
          : i === 4
            ? [entry.cells[6], v].map(n => (n === null ? '—' : formatNumber.format(n))).join('/')
            : i === 0
              ? entry.status
              : i >= 4
                ? (v === null ? '—' : formatNumber.format(v))
                : (v || '—');

        const td = createNode('td', display, i >= 4 ? 'num' : '');
        if (i === 0) {
          const badge = createNode('span', entry.status, 'badge ' + (entry.completed ? 'completed' : 'pending'));
          td.replaceChildren(badge);
        }
        tr.append(td);
      });

      tr.append(createNode('td', entry.deadline === null ? '—' : isoDay(entry.deadline)));

      const forecast = forecastOf(entry, now);
      const fc = createNode('td', '', 'forecast');
      fc.append(createNode('span', forecast.label, 'badge ' + forecast.style));
      if (forecast.detail) fc.append(createNode('small', forecast.detail));
      if (forecast.title) fc.title = forecast.title;
      tr.append(fc);

      group.append(tr);
    }

    this.applyColumnSettings();
  }

  clearTable() {
    const table = this.el.orders;
    while (table.tBodies.length) table.tBodies[0].remove();
  }

  // ---------- 列显示设置 ----------

  initColumns(storageKey) {
    this.columnStorageKey = storageKey;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(saved)) {
        for (const name of saved) {
          if (this.columnNames.includes(name) && !REQUIRED_COLUMNS.has(name)) this.hiddenColumns.add(name);
        }
      }
    } catch {
      this.el.columnHint.textContent = '未能读取之前的设置，已显示全部列。必显列不可隐藏。';
    }

    this.buildColumnOptions();
    this.applyColumnSettings();
    this.el.columnButton.onclick = () => this.el.columnDialog.showModal();
  }

  buildColumnOptions() {
    const options = this.el.columnOptions;
    options.replaceChildren();

    for (const name of this.columnNames) {
      const label = createNode('label', '', 'column-option');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = !this.hiddenColumns.has(name);
      check.disabled = REQUIRED_COLUMNS.has(name);
      check.addEventListener('change', () => {
        if (REQUIRED_COLUMNS.has(name)) {
          check.checked = true;
          return;
        }
        if (check.checked) this.hiddenColumns.delete(name);
        else this.hiddenColumns.add(name);
        this.applyColumnSettings();
        this.saveColumns();
      });

      label.append(check, createNode('span', name));
      if (check.disabled) label.append(createNode('small', '必显'));
      options.append(label);
    }
  }

  saveColumns() {
    try {
      localStorage.setItem(this.columnStorageKey, JSON.stringify([...this.hiddenColumns]));
      this.el.columnHint.textContent = '设置已保存，必显列不可隐藏。';
    } catch {
      this.el.columnHint.textContent = '当前浏览器无法保存设置，本次选择仅在刷新前有效。';
    }
  }

  applyColumnSettings() {
    const visibleCount = this.columnNames.length - this.hiddenColumns.size;

    Array.from(this.el.head.cells).forEach((th, i) => {
      th.hidden = this.hiddenColumns.has(this.columnNames[i]);
    });

    for (const group of this.el.orders.tBodies) {
      for (const row of group.rows) {
        if (row.classList.contains('date-group')) row.cells[0].colSpan = visibleCount;
        else Array.from(row.cells).forEach((td, i) => {
          td.hidden = this.hiddenColumns.has(this.columnNames[i]);
        });
      }
    }
  }

  // ---------- 状态提示 ----------

  setNotice(text, isError = false) {
    const notice = this.el.notice;
    if (!text) {
      notice.hidden = true;
      notice.className = '';
      return;
    }
    notice.hidden = false;
    notice.className = isError ? 'error' : '';
    notice.textContent = text;
  }

  updateCount(text) {
    this.el.count.textContent = text;
  }

  updatePage(text, prevDisabled, nextDisabled) {
    this.el.page.textContent = text;
    this.el.prev.disabled = prevDisabled;
    this.el.next.disabled = nextDisabled;
  }

  setStamp(text) {
    this.el.stamp.textContent = text;
  }

  setControlsEnabled(enabled) {
    this.el.status.disabled = !enabled;
    this.el.categoryFilter.disabled = !enabled;
    this.el.search.disabled = !enabled;
    this.el.months.disabled = !enabled;
    this.el.orderDate.disabled = !enabled;
  }

  setRefreshBusy(busy) {
    this.el.refresh.disabled = busy;
    this.el.refresh.textContent = busy ? '刷新中…' : '刷新数据';
  }
}
