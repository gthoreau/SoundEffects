// MacFolderIcon — the project folder's own icon (0.8.0, Figma "ProjectFolder" 1561:8001).
//
// A project is a plain Finder folder (`<Name>/` with `<Name>.sefx` and `Assets/`), not
// a package, so no plist key can give it an icon: the app sets a custom folder icon
// on it each time it writes one (NSWorkspace setIcon:forFile:, the Finder's own
// "paste an icon" in Get Info). The icon is ProjectFolder.icns in the running app's
// Resources. A copy that drops extended attributes and the folder's hidden "Icon\r"
// file (some zips, git) loses it: only cosmetic, the next save puts it back.
// A no-op off macOS.

#pragma once

#include <juce_core/juce_core.h>

namespace os8::folderIcon {

/** Give `folder` the project folder icon. Quietly does nothing if the icon is not in
    the bundle or the Finder refuses (a read-only volume): the save itself succeeded. */
void applyProjectIcon (const juce::File& folder);

} // namespace os8::folderIcon
