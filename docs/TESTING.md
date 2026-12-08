# 回归验证

## 常规检查

```bash
node scripts/validate-extension.mjs
node scripts/test-extension-logic.mjs
node scripts/test-player-adapter.mjs
node scripts/test-community-client.mjs
npm --prefix server test
npm --prefix server run check
```

Worker 测试使用 SQLite 运行所有迁移和真实贡献接口查询，检查超过 500 条投稿的总统计、同时间创建的记录翻页、撤回投稿排除和非法游标。测试只使用内存数据库。

## Chromium 页面流程

在项目根目录启动本地静态服务器：

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

另一个终端使用已安装的 Ego Browser：

```bash
ego-browser nodejs <<'EOF'
const task = await taskSpace("抖音片段助手页面回归");
const { runBrowserFlows } = await import(process.cwd() + "/scripts/test-browser-flows.mjs");
await runBrowserFlows(task.page("p1"), "http://127.0.0.1:8765");
await task.finish({ keep: [] });
EOF
```

该验证运行实际页面 DOM、按钮处理和定时器，但使用模拟 Chrome 存储、视频时钟与社区接口；不会上传线上数据。每次使用新页面，可避免上一轮测试数据影响结果。

覆盖连续时间微调、编辑区保持展开、片段开头播放、超过 15 秒预览、提交响应丢失后幂等重试、提交后刷新继续跳过、云端修改/撤回及时更新、迟到的旧查询不能覆盖新修订，以及贡献中心多页加载和断网后恢复按钮并保留列表。页面流程验证目前由维护者本地运行；CI 自动运行常规检查。

正式发布前还需在抖音网页版人工检查推荐流、作品详情、全屏和切换作品。这些站点结构和实际媒体播放行为不能由模拟接口测试完全覆盖。
# 0.9.1 存储及生命周期回归

## 0.9.2 真实加载扩展

执行 `npm ci`、`npx playwright install chromium --no-shell`、`npm run test:e2e`。CI 自动运行相同步骤（Linux 使用 `--with-deps`）。

测试在临时配置中加载原始 manifest：真实 Chrome 存储、后台消息和隔离世界，不替换这些 API。只将抖音页面网络请求替换成静态播放器夹具，关闭社区共享并拦截公共 API，不产生真实投稿。覆盖 Esc/Tab 与焦点返回、两页草稿同步、并发计数、重复导入、后台停止后恢复、扩展重载后旧内容脚本清理。测试退出时关闭浏览器并删除仅由测试创建的临时配置目录。仍不等于真实抖音站点的兼容性验收。

运行 `node scripts/test-storage-lifecycle.mjs`：验证两个页面并发计数、不同草稿合并、同一草稿修改冲突、后台重启后身份稳定、拖到结尾不能完成预览，以及失效脚本停止计时器和请求。

这些检查模拟 Chrome 消息和存储边界；仍需在重新加载的真实扩展中测试两个抖音标签页，不等同于线上播放器验收。
