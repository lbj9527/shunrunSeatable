import Context from './context';
import OrdersModel from './model/orders';
import UIManager from './ui-manager';
import { MESSAGES, PAGE_SIZE, REFRESH_INTERVAL, STORAGE_PREFIX } from './constants';
import { productionDeadline, monthStart, validMonthInput } from './utils';

/**
 * 主控制器：加载数据、编排筛选与刷新、串联模型与界面。
 */
export default class App {
  constructor() {
    this.context = new Context();
    this.model = new OrdersModel();
    this.ui = new UIManager();

    this.ready = false;
    this.loading = false;
    this.hasSnapshot = false;
    this.lastUpdated = '';
    this.page = 1;
    this.monthCount = 0;
    this.refreshTimer = null;

    const key = STORAGE_PREFIX + location.pathname;
    this.columnStorageKey = key;
    this.monthStorageKey = key + ':months';
  }

  async init() {
    this.ui.buildTableHead();
    this.ui.buildStatsCards();
    this.ui.initColumns(this.columnStorageKey);
    this.restoreMonth();
    this.bindEvents();
    this.ui.updateOrderStatPeriod(this.monthCount, this.ui.el.orderDate.value);

    this.startTimer();
    await this.load();
  }

  bindEvents() {
    const el = this.ui.el;

    el.months.oninput = () => this.onMonthsInput();
    el.refresh.onclick = () => this.load();
    el.statsToggle.onclick = () => this.ui.setStatsCollapsed(!el.stats.hidden);

    const onFilterChange = () => {
      this.page = 1;
      this.render();
    };
    el.search.oninput = onFilterChange;
    el.status.onchange = onFilterChange;
    el.categoryFilter.onchange = onFilterChange;

    el.prev.onclick = () => {
      this.page--; this.render();
    };
    el.next.onclick = () => {
      this.page++; this.render();
    };

    el.orderDate.onclick = event => this.openCalendar(event);
    el.orderDate.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') this.openCalendar(event);
    };
    el.orderDate.onchange = () => this.applyOrderDate();
    el.clearDate.onclick = () => {
      el.orderDate.value = '';
      this.applyOrderDate();
      el.orderDate.focus();
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.stopTimer();
        return;
      }
      this.startTimer();
      this.load();
    });
  }

  // ---------- 本地偏好 ----------

  restoreMonth() {
    try {
      const saved = localStorage.getItem(this.monthStorageKey);
      if (saved !== null && validMonthInput(saved)) {
        this.monthCount = Number(saved);
        this.ui.el.months.value = String(this.monthCount);
      }
      this.ui.el.monthHelp.textContent = '按下单日期筛选。请输入非负整数，0 表示全部。有效设置会在此浏览器中自动保存。';
    } catch {
      this.ui.el.monthHelp.textContent = '无法读取上次的时间范围，默认显示全部。请输入非负整数，0 表示全部。';
    }
  }

  onMonthsInput() {
    const input = this.ui.el.months;
    const raw = input.value.trim();
    const valid = validMonthInput(raw);

    input.setAttribute('aria-invalid', String(!valid));
    this.ui.el.monthError.hidden = valid;
    const reason = /^[0-9]+$/.test(raw) ? '月份数过大，请输入较小的整数。' : '请输入非负整数，0 表示全部。';
    const scope = this.monthCount ? '最近 ' + this.monthCount + ' 个月的' : '全部时间的';
    this.ui.el.monthError.textContent = valid ? '' : reason + '当前仍显示' + scope + '订单。';
    if (!valid) return;

    this.monthCount = Number(raw);
    try {
      localStorage.setItem(this.monthStorageKey, String(this.monthCount));
      this.ui.el.monthHelp.textContent = '时间范围已保存在此浏览器中。输入 0 可恢复显示全部订单。';
    } catch {
      this.ui.el.monthHelp.textContent = '筛选已生效，但浏览器未能保存此设置。刷新后可能无法恢复本次选择。';
    }

    this.page = 1;
    this.render();
  }

  // ---------- 日期筛选 ----------

  openCalendar(event) {
    const input = this.ui.el.orderDate;
    if (typeof input.showPicker !== 'function') return;
    try {
      input.showPicker();
      event.preventDefault();
    } catch {
      // 内嵌页面可能限制 showPicker；保留原生日期控件的默认操作。
    }
  }

  applyOrderDate() {
    const value = this.ui.el.orderDate.value;
    this.ui.el.chosenDate.textContent = value;
    this.ui.el.clearDate.hidden = !value;
    this.page = 1;
    this.render();
  }

  // ---------- 渲染 ----------

  render() {
    const el = this.ui.el;
    this.ui.updateOrderStatPeriod(this.monthCount, el.orderDate.value);

    const today = new Date();
    const monthEnd = new Date(today);
    monthEnd.setHours(24, 0, 0, 0);
    const monthFilterStart = this.monthCount ? monthStart(today, this.monthCount) : null;

    const dayStart = el.orderDate.value ? productionDeadline(el.orderDate.value) : null;
    let dayEnd = null;
    if (dayStart !== null) {
      const next = new Date(dayStart);
      next.setDate(next.getDate() + 1);
      dayEnd = next.getTime();
    }

    const filtered = this.model.filter({
      search: el.search.value,
      status: el.status.value,
      category: el.categoryFilter.value,
      monthStart: monthFilterStart,
      monthEnd: monthEnd.getTime(),
      dayStart,
      dayEnd,
    });

    this.ui.renderStats(this.model.computeStats(filtered));

    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    this.page = Math.min(this.page, pages);
    const now = today.getTime();
    const start = (this.page - 1) * PAGE_SIZE;

    this.ui.renderTable(
      filtered.slice(start, start + PAGE_SIZE),
      now,
      (entry, current) => this.model.forecast(entry, current)
    );

    if (filtered.length > 0) this.ui.setNotice('');
    else this.ui.setNotice(this.model.isEmpty() ? '暂无订单记录。' : '没有符合条件的订单，请调整筛选条件。');

    this.ui.updateCount(`当前 ${filtered.length} 条 / 全部 ${this.model.getEntries().length} 条`);
    this.ui.updatePage(`${this.page} / ${pages}`, this.page <= 1, this.page >= pages);
  }

  // ---------- 数据加载 ----------

  syncLabel() {
    return MESSAGES.SYNC_LABEL + (this.lastUpdated ? ' · 最近更新 ' + this.lastUpdated : '');
  }

  startTimer() {
    this.stopTimer();
    if (!document.hidden) this.refreshTimer = setInterval(() => this.load(), REFRESH_INTERVAL);
  }

  stopTimer() {
    clearInterval(this.refreshTimer);
    this.refreshTimer = null;
  }

  async load() {
    if (this.loading || document.hidden) return;
    this.loading = true;

    const el = this.ui.el;
    this.ui.setRefreshBusy(true);
    this.ui.setStamp(this.syncLabel() + ' · 正在读取订单');

    if (!this.hasSnapshot) {
      this.ui.setNotice('正在读取订单…');
      this.ui.clearTable();
      this.ui.clearStats();
      this.ui.updateCount('正在加载');
      this.ui.updatePage('—', true, true);
    }

    try {
      const options = window.__HTML_PAGE_DEV_CONFIG__ || null;
      if (!this.ready) {
        await this.context.init(options);
        this.ready = true;
      }

      const { metadata, rows } = await this.context.loadAllRows(loaded => {
        if (!this.hasSnapshot) this.ui.setNotice(`已读取 ${loaded} 条订单…`);
      });
      this.model.setOrders(rows, metadata);

      const selected = el.status.value;
      this.ui.renderStatusOptions(this.model.getStatuses(), selected);

      this.ui.setNotice('');
      this.render();

      this.hasSnapshot = true;
      this.ui.setControlsEnabled(true);
      this.lastUpdated = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      this.ui.setStamp(this.syncLabel());
    } catch (error) {
      const code = Number(error?.response?.status ?? error?.status);
      const message = code === 403 ? MESSAGES.NO_PERMISSION
        : code === 400 ? MESSAGES.BAD_REQUEST
          : error?.message === 'columns' ? MESSAGES.MISSING_FIELDS
            : MESSAGES.LOAD_FAILED;

      if (this.hasSnapshot) {
        this.ui.setStamp(this.syncLabel() + ' · 刷新失败，当前显示上次成功读取的数据。' + message);
      } else {
        this.ui.setStamp(this.syncLabel() + ' · 尚未加载成功');
        this.ui.setNotice(message, true);
        this.ui.updateCount('数据未加载');
      }
    } finally {
      this.loading = false;
      this.ui.setRefreshBusy(false);
    }
  }
}
