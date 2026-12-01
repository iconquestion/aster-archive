# 第 23 关档案解密模块

模块使用 RustCrypto `aes-gcm` 0.10.3 的 AES-256-GCM 认证解密实现（MIT 或 Apache-2.0）。`Cargo.lock` 固定依赖及校验值，`rust-toolchain.toml` 固定 Rust 版本与 WASM 目标。
WASM 运行依赖的许可声明随静态资源发布，见 [第三方许可](../../public/23-f6y5v4v0k0/third-party-licenses.txt)。

安装 Rustup 后，在仓库根目录运行：

```sh
bash scripts/build-level-23-wasm.sh
```

脚本使用锁定依赖进行 Release 构建，将结果写入 `public/23-f6y5v4v0k0/archive.wasm`。构建配置关闭 panic 展开并移除调试符号，不做额外混淆。

JavaScript 胶水层分配一段 WASM 内存，依次写入 32 字节密钥、12 字节 IV、16 字节认证标签和密文。解密成功时，RustCrypto 在原位写入明文；胶水层读取结果后清理并释放缓冲区。认证失败时不返回明文。
