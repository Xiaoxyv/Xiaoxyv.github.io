# Xiaoxyv · Personal Homepage

个人主页，部署在 GitHub Pages：

- 站点：<https://xiaoxyv.github.io/>
- 仓库：<https://github.com/Xiaoxyv/Xiaoxyv.github.io>

## 页面结构

单页长滚动，四个区块：

| 区块 | 内容 |
|---|---|
| Hero | 名字、一句话定位、bilibili / 网易云 / 知乎入口 |
| About | 写代码、听什么歌、诗和远方（画像取自 B 站签名与网易云歌单，不涉及仓库） |
| Platforms | bilibili 与网易云的个人信息卡（头像、简介、粉丝/歌单等公开数据） |
| Tools | 工具目录：口琴工具 |
| Contact | 联系方式（GitHub issue） |

## 部署

`main` 分支根目录就是站点根目录，推送即发布（GitHub Pages 通常 30 秒内生效）：

```powershell
git add -A
git commit -m "redesign: flat static homepage"
git push --force origin main   # 历史重写后的首次发布；之后普通 push
```
