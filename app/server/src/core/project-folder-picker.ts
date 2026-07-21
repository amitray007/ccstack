const PICK_FOLDER_SCRIPT = `
tell application "Finder"
  activate
  try
    set chosenFolder to choose folder with prompt "Choose a project folder for claude-stack"
    return POSIX path of chosenFolder
  on error number -128
    return "__CCSTACK_CANCELLED__"
  end try
end tell
`;

export class NativeFolderPickerUnavailableError extends Error {}

/**
 * Open the host's native macOS folder chooser. This stays server-side because browser file
 * inputs intentionally do not expose an absolute filesystem path to JavaScript, while ccstack
 * needs that path to read and write the selected project's `.claude/` directory.
 */
export async function pickProjectFolderMacOS(): Promise<string | undefined> {
  if (process.platform !== "darwin") {
    throw new NativeFolderPickerUnavailableError(
      "The native folder picker is currently available on macOS only. Paste an absolute path instead.",
    );
  }

  const processHandle = Bun.spawn(["/usr/bin/osascript", "-e", PICK_FOLDER_SCRIPT], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(processHandle.stdout).text(),
    new Response(processHandle.stderr).text(),
    processHandle.exited,
  ]);

  if (exitCode !== 0) {
    throw new Error(stderr.trim() || "Could not open the macOS folder picker.");
  }

  const selectedPath = stdout.trim();
  if (!selectedPath || selectedPath === "__CCSTACK_CANCELLED__") return undefined;
  return selectedPath;
}
