# typed: strict
# frozen_string_literal: true

# Homebrew formula for ccstack. Rendered by the release workflow; do not hand-edit.
class Ccstack < Formula
  desc "Manage Claude Code configuration across global and project scopes"
  homepage "https://github.com/amitray007/ccstack"
  version "{{VERSION}}"

  on_macos do
    on_arm do
      url "https://github.com/amitray007/homebrew-tap/releases/download/{{TAG}}/ccstack-{{VERSION}}-darwin-arm64.tar.gz"
      sha256 "{{DARWIN_ARM64_SHA256}}"
    end
    on_intel do
      url "https://github.com/amitray007/homebrew-tap/releases/download/{{TAG}}/ccstack-{{VERSION}}-darwin-x64.tar.gz"
      sha256 "{{DARWIN_X64_SHA256}}"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/amitray007/homebrew-tap/releases/download/{{TAG}}/ccstack-{{VERSION}}-linux-arm64.tar.gz"
      sha256 "{{LINUX_ARM64_SHA256}}"
    end
    on_intel do
      url "https://github.com/amitray007/homebrew-tap/releases/download/{{TAG}}/ccstack-{{VERSION}}-linux-x64.tar.gz"
      sha256 "{{LINUX_X64_SHA256}}"
    end
  end

  def install
    bin.install "ccstack"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/ccstack --version").strip
    assert_match "ccstack", shell_output("#{bin}/ccstack --help")
  end
end
