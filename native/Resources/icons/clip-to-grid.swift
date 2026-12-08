// clip-to-grid.swift — trims an icon PNG to Apple's app-icon grid, in place.
//
//   swift clip-to-grid.swift AppIcon.iconset/*.png && iconutil -c icns AppIcon.iconset
//
// Why (0.8.0): macOS 26 puts any app icon whose shape is not the grid's rounded
// square into a light plate of its own. AppIcon (Figma 1561:7942) is drawn on the
// grid — an 824 px body 100 px in from each edge of 1024, corner radius 185 — but
// its black outline is a 20 px CENTRED stroke, so 10 px of it lies outside the body,
// and that is enough to be plated. Clipping every size to the body keeps the inner
// half of the outline and gets the icon out of the plate (checked with
// NSWorkspace iconForFile on macOS 26). Run it after every export from Figma (after
// unmatte.swift), unless
// the stroke there becomes an inside stroke.

import AppKit

for path in CommandLine.arguments.dropFirst() {
    guard let source = NSImage (contentsOfFile: path),
          let bitmap = source.representations.first as? NSBitmapImageRep else {
        FileHandle.standardError.write ("clip-to-grid: cannot read \(path)\n".data (using: .utf8)!)
        exit (1)
    }
    let side = bitmap.pixelsWide
    let k = CGFloat (side) / 1024
    guard let out = NSBitmapImageRep (bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side,
                                      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { exit (1) }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext (bitmapImageRep: out)
    NSBezierPath (roundedRect: NSRect (x: 100 * k, y: 100 * k, width: 824 * k, height: 824 * k),
                  xRadius: 185 * k, yRadius: 185 * k).addClip()
    bitmap.draw (in: NSRect (x: 0, y: 0, width: side, height: side))
    NSGraphicsContext.restoreGraphicsState()
    try! out.representation (using: .png, properties: [:])!.write (to: URL (fileURLWithPath: path))
}
