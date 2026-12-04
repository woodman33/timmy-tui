#!/bin/sh
# Build upstream NCAP 1.9.2 on macOS using the system Xcode SDK (libpcap and libresolv).
# SHA-256 from https://deb.debian.org/debian/pool/main/n/ncap/ncap_1.9.2-8.1.dsc
set -eu
case "$(uname -s):$(uname -m)" in
  Darwin:arm64) build=arm-apple-darwin ;;
  Darwin:x86_64) build=x86_64-apple-darwin ;;
  *) echo 'The Timmy NCAP reader requires macOS.' >&2; exit 1 ;;
esac
prefix="$HOME/.local/share/timmy/tools/ncap-1.9.2"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
cd "$scratch"
curl --proto '=https' -fsSL -o ncap.tar.gz https://deb.debian.org/debian/pool/main/n/ncap/ncap_1.9.2.orig.tar.gz
echo 'd060bc3f89c90e1aa2e54716b722d4f4ef4a57e0174003d02d9ef11bbbb47993  ncap.tar.gz' | shasum -a 256 -c -
tar -xzf ncap.tar.gz
sdk=$(xcrun --show-sdk-path)
# The 2009 configure script looks for ISC libbind. Darwin provides its resolver API in libresolv.
mkdir -p resolver/include/bind resolver/lib
ln -s "$sdk/usr/include/arpa" resolver/include/bind/arpa
ln -s "$sdk/usr/lib/libresolv.tbd" resolver/lib/libbind.tbd
cd ncap-1.9.2
CC=clang CFLAGS='-O2 -std=gnu11 -Wno-deprecated-declarations' ./configure \
  --build="$build" --with-libpcap="$sdk/usr" --with-libbind="$scratch/resolver" --disable-shared --prefix="$prefix"
make -j4 ncaptool AM_CFLAGS=
install -d -m 755 "$prefix/bin"
install -m 755 ncaptool "$prefix/bin/ncaptool"
