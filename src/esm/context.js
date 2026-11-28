import { HTMLPageSDK } from 'seatable-html-page-sdk';
import { TABLE_NAME, ROW_FETCH_LIMIT } from './constants';

/**
 * 封装 SeaTable HTML Page SDK，负责初始化与数据读取。
 * 生产环境无需传参；本地开发时 options 由 window.__HTML_PAGE_DEV_CONFIG__ 注入。
 */
export default class Context {
  constructor() {
    this.sdk = null;
  }

  async init(options) {
    this.sdk = new HTMLPageSDK(options);
    await this.sdk.init();
  }

  /**
   * 分页读取整表，返回原始行与字段元数据。
   * @param {(loaded:number)=>void} [onProgress] 每读取一页后的回调
   */
  async loadAllRows(onProgress) {
    const rows = [];
    let metadata = [];
    let start = 0;

    while (true) {
      const res = await this.sdk.listRows({
        tableName: TABLE_NAME,
        start,
        limit: ROW_FETCH_LIMIT,
      });

      const meta = res?.data?.metadata;
      const results = res?.data?.results;
      if (!Array.isArray(results)) throw new Error('response');
      if (!metadata.length && Array.isArray(meta)) metadata = meta;
      if (!results.length) break;

      rows.push(...results);
      start += results.length;
      if (onProgress) onProgress(start);
    }

    return { metadata, rows };
  }
}
