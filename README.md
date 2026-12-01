# SparkNote

SparkNote 是一个轻量、私有部署的 Markdown 笔记系统，适合个人知识管理、项目文档和代码资料整理。项目采用 Obsidian 风格的三栏工作区：功能图标栏、文件夹与笔记目录树、内容编辑区，并使用 Milkdown Crepe 提供所见即所得的 Markdown 编辑体验。

当前版本：`1.0.0`

## 主要功能

- 左侧提供笔记、待办与设置入口，目录栏支持调宽、收起和展开状态记忆
- 文件夹最多三级，目录树支持一键展开或折叠，打开笔记时显示完整路径
- 文件夹与笔记支持行内命名、重命名和置顶，文件夹可在同一目录内排序，笔记可拖到其他文件夹
- 标题、正文和文件夹名称搜索
- 独立待办清单：添加、编辑、完成/重置、三级优先级、拖拽排序、筛选和搜索
- 待办直接保存到服务器 SQLite，随完整备份与 ZIP 导出一并保存
- 删除不可撤销。删除文件夹时会显示确认提示，并同时删除其子文件夹和笔记
- Milkdown Crepe Markdown 编辑器
- 支持在笔记正文中嵌入 HTML 交互块
- 代码块语法高亮、语言选择、复制反馈和长代码滚动
- 表格、列表、引用、链接、图片及常用 Markdown 格式
- Markdown 导入、单篇导出和全部笔记 ZIP 下载
- 图片上传
- SQLite 数据备份、下载和删除
- 正文直接保存到服务器，支持自动保存、修订版本检查和切换前保存，不使用浏览器正文草稿缓存
- 可选 HTTP Basic Auth

## HTML 交互块

在编辑器的空段落输入 `/HTML`，选择「HTML 交互块」，粘贴页面源码后点击「预览」。通过「编辑源码」可继续修改。内联 CSS、JavaScript 和本地表单控件可以在预览中运行，只读时仍可操作预览中的控件。

导出的 Markdown 使用带版本标记的围栏保存源码。普通的 `html` 代码围栏用于展示源码。

````markdown
```html-interactive sparknote:v1
<button onclick="this.textContent = '已点击'">点击试试</button>
```
````

预览在沙盒 iframe 中运行，无法读取 SparkNote 的页面和存储。网络资源、常见网络请求、外部导航和表单提交均受限制。将展示所需的 CSS、JavaScript 和数据内联到源码中。

## 技术栈

- 前端：React 19、TypeScript、Vite
- 编辑器：Milkdown Crepe 7、ProseMirror、CodeMirror 6
- 后端：Node.js、Fastify 5
- 数据库：SQLite、better-sqlite3、WAL 模式
- 进程管理：PM2
- 反向代理：Apache 示例配置，也可以使用 Nginx

## 项目结构

```text
sparknote/
├─ backend/                 Fastify API 与 SQLite 数据层
├─ frontend/                React 前端
│  ├─ src/                  前端源码
│  └─ dist/                 生产构建产物，不提交 Git
├─ data/                    SQLite 数据与备份，不提交实际数据
├─ uploads/                 上传图片，不提交实际图片
├─ deploy/                  Web 服务器配置示例
├─ docs/                    项目文档
├─ scripts/                 开发和部署辅助脚本
├─ ecosystem.config.cjs     PM2 配置
├─ .env.example             环境变量模板
└─ package.json             根目录命令
```

更完整的当前状态见 [项目状态文档](docs/PROJECT_STATUS.md)。

## 数据兼容

本次界面重构移除了颜色与文字标签系统以及回收站功能，保留现有 SQLite 笔记和图片存储。旧数据库中的标签表与历史软删除记录不会被自动清除，历史软删除内容仍不展示。新执行的删除操作会直接移除对应笔记或文件夹及其内容，无法还原。

服务启动时会给现有数据库补充文件夹的上级字段。已有文件夹作为一级目录保留，导出的 ZIP 按目录层级保存笔记。

## 本地开发

### 环境要求

- Node.js 20+
- npm
- Windows、Linux 或 macOS

### 安装依赖

```bash
npm run install:all
```

### 配置环境变量

复制 `.env.example` 为 `.env`。本地 Windows 开发可以保留默认相对目录，`HOST` 建议使用 `127.0.0.1`。

PowerShell：

```powershell
Copy-Item .env.example .env
```

Linux/macOS：

```bash
cp .env.example .env
```

### 启动开发环境

```bash
npm run dev
```

开发脚本会同时启动后端 API 和 Vite 前端，并自动选择可用端口。

### 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 同时启动前后端开发环境 |
| `npm run build` | 构建前端生产文件 |
| `npm run check` | 执行锁文件和 TypeScript 检查 |
| `npm run test:api` | 使用独立临时数据执行后端功能回归 |
| `npm start` | 使用当前 `frontend/dist` 启动生产后端 |
| `npm run install:all` | 安装前后端依赖 |

## 生产部署

项目的生产结构是一个 Node.js 服务：Fastify 同时提供 API、上传文件和 `frontend/dist` 中的前端页面。因此不需要单独运行 Vite 服务。

以下示例使用 Ubuntu/Debian、PM2、Apache，并将项目部署到 `/var/www/tool/sparknote`。

### 1. 将代码推送到 GitHub

```bash
git add .
git commit -m "描述本次更新"
git push origin main
```

GitHub 只管理代码。`.env`、SQLite 数据库、备份、上传图片、日志、依赖和构建产物均被 `.gitignore` 排除。

### 2. 在服务器克隆项目

```bash
sudo mkdir -p /var/www/tool
sudo chown -R "$USER":"$USER" /var/www/tool

cd /var/www/tool
git clone https://github.com/HelloWuJiaYi/SparkNote.git sparknote
cd sparknote
```

私有仓库建议使用 GitHub Deploy Key，并通过 SSH 地址克隆。

### 3. 安装依赖并构建

服务器需要 Node.js 20+、npm、Git，以及在必要时编译 `better-sqlite3` 的 C/C++ 工具链和 Python 3。

```bash
mkdir -p data/backups uploads/images logs

npm ci --prefix backend
npm ci --prefix frontend --include=optional
npm run build
```

构建成功后应存在 `frontend/dist`。

### 4. 配置生产环境

```bash
cp .env.example .env
nano .env
```

推荐配置：

```env
PORT=4010
HOST=127.0.0.1

SPARKNOTE_ROOT=/var/www/tool/sparknote
DATA_DIR=/var/www/tool/sparknote/data
UPLOAD_DIR=/var/www/tool/sparknote/uploads
BACKUP_DIR=/var/www/tool/sparknote/data/backups
LOG_DIR=/var/www/tool/sparknote/logs

BASIC_AUTH_USER=your_name
BASIC_AUTH_PASS=your_strong_password

MAX_IMAGE_MB=10
PUBLIC_UPLOAD_PREFIX=/uploads
```

不要把生产 `.env` 提交到 Git。公网部署必须配置强密码和 HTTPS。

### 5. 使用 PM2 启动

仓库内的 `ecosystem.config.cjs` 默认工作目录为 `/var/www/tool/sparknote`。

```bash
sudo npm install -g pm2

cd /var/www/tool/sparknote
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

执行 `pm2 startup` 输出的系统命令后，检查服务：

```bash
pm2 status
pm2 logs sparknote
curl -u 用户名:密码 http://127.0.0.1:4010/api/health
```

SparkNote 使用 SQLite，PM2 必须保持单实例，不要使用 cluster 多实例模式。

### 6. 配置 Apache 与 HTTPS

仓库提供 `deploy/apache-sparknote.conf` 示例。修改其中的域名后执行：

```bash
sudo a2enmod proxy proxy_http ssl headers
sudo cp deploy/apache-sparknote.conf /etc/apache2/sites-available/sparknote.conf
sudo a2ensite sparknote.conf
sudo apachectl configtest
sudo systemctl reload apache2
```

示例中的 HTTPS 部分默认被注释，仍需配置有效 SSL 证书。公网只开放 `80/443`，不要暴露 `4010`。

## 迁移现有数据

数据库和图片不会经过 GitHub。首次部署已有数据时，需要单独传输：

```powershell
scp "F:\sparknote\data\sparknote.sqlite" 用户名@服务器IP:/var/www/tool/sparknote/data/
scp -r "F:\sparknote\uploads\images" 用户名@服务器IP:/var/www/tool/sparknote/uploads/
```

替换正在使用的数据库前先停止服务：

```bash
pm2 stop sparknote
```

生产数据应定期复制到项目目录之外的备份位置。

## 通过 GitHub 更新服务器

本地完成修改并推送：

```bash
git add .
git commit -m "描述本次更新"
git push origin main
```

服务器拉取并发布：

```bash
cd /var/www/tool/sparknote

git pull --ff-only
npm ci --prefix backend
npm ci --prefix frontend --include=optional
npm run build
pm2 restart sparknote --update-env
```

`git pull` 不会覆盖服务器上的 `.env`、SQLite 数据库、备份和上传图片。

当前仓库尚未配置 GitHub Actions，因此推送后不会自动部署。若需要自动发布，可增加 GitHub Actions、服务器 Deploy Key 和 SSH 部署工作流。

## 安全与备份

- 项目定位为个人私有笔记系统，不包含完整的多用户账号与权限系统。
- 公网部署时启用 Basic Auth，并且必须使用 HTTPS。
- `/uploads/` 是静态公开路径，不应上传敏感原始文件名或非笔记图片。
- 生产环境保持单个 Node.js/PM2 实例。
- 更新和迁移前备份 `data/sparknote.sqlite` 与 `uploads/images`。
- 不要将 `.env`、数据库或上传文件提交到 GitHub。
