// vitest 配置：导出纯对象，兼容本地 npm test 与免预装 npx vitest run。
// 十二条判据不经过这里——它们是 `node skill/xxx.mjs` 直跑的零依赖脚本。
import { availableParallelism } from 'node:os';

const isWin = process.platform === 'win32';
const cpuCount = typeof availableParallelism === 'function' ? availableParallelism() : 4;

export default {
  test: {
    include: ['tests/**/*.test.mjs'],
    reporters: ['default'],
    // 各测试文件均在独立 mkdtemp 沙箱与纯函数上运行，关闭重复 Worker 隔离以压低冷启动开销
    isolate: false,
    // Windows 下创建 node/git 子进程与 Defender 扫描开销约为 Linux 的 5-10 倍，收敛并发度防全套联跑抢占超时
    ...(isWin ? { maxWorkers: Math.min(2, Math.max(1, Math.floor(cpuCount / 2))) } : {}),
    testTimeout: isWin ? 90000 : 30000,
    hookTimeout: isWin ? 60000 : 30000,
  },
};
