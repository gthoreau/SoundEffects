#include "MacFolderIcon.h"

#import <AppKit/AppKit.h>

namespace os8::folderIcon {

void applyProjectIcon (const juce::File& folder)
{
    // Contents/MacOS/<binary> -> Contents/Resources/ProjectFolder.icns
    const auto icns = juce::File::getSpecialLocation (juce::File::currentExecutableFile)
                          .getParentDirectory().getSiblingFile ("Resources")
                          .getChildFile ("ProjectFolder.icns");
    if (! icns.existsAsFile() || ! folder.isDirectory())
        return;

    @autoreleasepool
    {
        NSString* icnsPath   = [NSString stringWithUTF8String: icns.getFullPathName().toRawUTF8()];
        NSString* folderPath = [NSString stringWithUTF8String: folder.getFullPathName().toRawUTF8()];
        if (icnsPath == nil || folderPath == nil)
            return;

        NSImage* image = [[NSImage alloc] initWithContentsOfFile: icnsPath];
        if (image == nil)
            return;
        [[NSWorkspace sharedWorkspace] setIcon: image
                                       forFile: folderPath
                                       options: 0];
       #if ! __has_feature (objc_arc)
        [image release];
       #endif
    }
}

} // namespace os8::folderIcon
