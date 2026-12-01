# 实盘训练 · 只读演示

这是 `dypspxl` 实盘训练界面的可点击静态演示，仅使用合成样本数据。

- 页面可直接打开：`index.html`
- 可查看账户概览、自选股、日 K、分时、五档、持仓、委托和成交
- 所有写操作只返回“演示站只读”，不会写入数据库
- **不含**真实账户、密码、Cookie、MySQL 数据或真实交易流水

## 在线地址

仓库启用 GitHub Pages 后访问：

`https://aukodeng-toy.github.io/aukodeng-spxl-demo/`

## 边界

GitHub Pages 只能承载静态页面，不能运行真实登录、MySQL、交易服务或历史同步。完整私有应用应部署在带 HTTPS 与仅本人身份访问控制的服务器上。

## 本地预览

```powershell
python -m http.server 8330
```

然后打开 `http://127.0.0.1:8330/`。
