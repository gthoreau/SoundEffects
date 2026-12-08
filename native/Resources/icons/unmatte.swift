// unmatte.swift — takes Figma's canvas grey back out of an exported icon, in place.
//
//   swift unmatte.swift ProjectFolder.iconset/*.png && iconutil -c icns ProjectFolder.iconset
//
// Why (0.8.0): the PNGs come from the Figma MCP's download_assets, which renders the
// node over the page's background colour, #F5F5F5, so the icons arrive opaque: the
// Finder drew a pale grey square behind the folder and the .sefx page. (The Plugin
// API's exportAsync is transparent, but its bytes overrun use_figma's return limit.)
//
// The grey is removed only where it is the OUTSIDE: a flood fill from the four
// corners through pixels of that grey becomes transparent; the pixels bordering it
// (the anti-aliased edge of the black outline) get the least opacity that explains
// them over #F5F5F5 ("colour to alpha"). Everything inside the outline stays as
// drawn, light colours included. Run it on all three icons after every export.
//
// AppIcon needs nothing more: its body is Apple's own shape (824 px at 100 px,
// radius 185.4, corner smoothing 60 %, as the template's "Forme de base"), which is
// the mask macOS 26 cuts every app icon with, so it is not put in a plate and the
// black outline follows the system's edge.

import AppKit

let bg: [Int] = [245, 245, 245]   // #F5F5F5
let tolerance = 2                 // per channel, for the encoder's rounding

for path in CommandLine.arguments.dropFirst() {
    guard let source = NSImage (contentsOfFile: path),
          let image = source.cgImage (forProposedRect: nil, context: nil, hints: nil) else {
        FileHandle.standardError.write ("unmatte: cannot read \(path)\n".data (using: .utf8)!)
        exit (1)
    }
    let w = image.width, h = image.height, count = w * h * 4
    let px = UnsafeMutablePointer<UInt8>.allocate (capacity: count)
    px.initialize (repeating: 0, count: count)
    defer { px.deallocate() }
    guard let ctx = CGContext (data: px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                               space: CGColorSpace (name: CGColorSpace.sRGB)!,
                               bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { exit (1) }
    ctx.draw (image, in: CGRect (x: 0, y: 0, width: w, height: h))

    func isGrey (_ p: Int) -> Bool
    {
        px[p * 4 + 3] == 255 && (0..<3).allSatisfy { abs (Int (px[p * 4 + $0]) - bg[$0]) <= tolerance }
    }

    // 1. the outside: flood fill from the corners
    var outside = [Bool] (repeating: false, count: w * h)
    var stack = [0, w - 1, (h - 1) * w, h * w - 1].filter (isGrey)
    for p in stack { outside[p] = true }
    while let p = stack.popLast()
    {
        let x = p % w, y = p / w
        for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)]
        {
            let nx = x + dx, ny = y + dy
            guard nx >= 0, ny >= 0, nx < w, ny < h else { continue }
            let q = ny * w + nx
            if !outside[q] && isGrey (q) { outside[q] = true; stack.append (q) }
        }
    }

    // 2. the edge: pixels touching the outside, made partly transparent
    var edge = [Bool] (repeating: false, count: w * h)
    for p in 0..<(w * h) where !outside[p]
    {
        let x = p % w, y = p / w
        for dy in -1...1 { for dx in -1...1 {
            let nx = x + dx, ny = y + dy
            if nx >= 0, ny >= 0, nx < w, ny < h, outside[ny * w + nx] { edge[p] = true }
        } }
    }

    for p in 0..<(w * h)
    {
        let i = p * 4
        if outside[p] { px[i] = 0; px[i + 1] = 0; px[i + 2] = 0; px[i + 3] = 0; continue }
        guard edge[p] else { continue }
        let c = (0..<3).map { CGFloat (px[i + $0]) / 255 }
        let b = bg.map { CGFloat ($0) / 255 }
        var a: CGFloat = 0
        for k in 0..<3 {
            a = max (a, c[k] > b[k] ? (c[k] - b[k]) / (1 - b[k]) : (b[k] - c[k]) / b[k])
        }
        a = min (1, a)
        for k in 0..<3 {
            let fg = a > 0 ? min (1, max (0, (c[k] - b[k]) / a + b[k])) : 0
            px[i + k] = UInt8 ((fg * a * 255).rounded())   // premultiplied
        }
        px[i + 3] = UInt8 ((a * 255).rounded())
    }

    guard let out = ctx.makeImage() else { exit (1) }
    try! NSBitmapImageRep (cgImage: out).representation (using: .png, properties: [:])!
        .write (to: URL (fileURLWithPath: path))
}
