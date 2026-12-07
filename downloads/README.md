# 安装包不在这个仓库里

LiteCraft-Android.apk（约 149 MiB）与 LiteCraft-Portable.zip（约 80 MiB）
超过 Cloudflare Pages 单文件 25 MiB 上限，也不适合走 Netlify 的 Git 部署，
因此不随静态站上传。

构建时，页面里的 downloads/ 链接会被改写为对象存储直链：

  https://ghfast.top/https://github.com/weizuhui/litecraft/releases/download/v1.3.0/<文件名>

本机 site/ 不受影响，仍由守护服务提供 downloads/ 并支持断点续传。
要换对象存储，设置 LC_CDN_BASE（R2 再设 LC_SHARECODE= 空）后重跑 build.js。
