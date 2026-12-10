// Draws the NashMax Capture app icon: the X monogram on a 5 × 7 dot-matrix display, Arcade Night colours.
// Usage: swift tools/make_icon.swift <out.png> [size]
import AppKit

let args = CommandLine.arguments
let out = URL(fileURLWithPath: args.count > 1 ? args[1] : "nashmax-app-icon-1024.png")
let px = args.count > 2 ? Int(args[2]) ?? 1024 : 1024

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: a)
}

let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: cs,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
let s = CGFloat(px) / 1024
ctx.scaleBy(x: s, y: s)
// flip so y grows downward like the brand's SVG grid
ctx.translateBy(x: 0, y: 1024)
ctx.scaleBy(x: 1, y: -1)

// macOS icon body: 824 × 824 at (100, 100), continuous-ish corners
let body = CGRect(x: 100, y: 100, width: 824, height: 824)
let path = CGPath(roundedRect: body, cornerWidth: 186, cornerHeight: 186, transform: nil)
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: 10), blur: 22, color: rgb(0x050014, 0.55))
ctx.addPath(path); ctx.setFillColor(rgb(0x140c2e)); ctx.fillPath()
ctx.restoreGState()
// raised screen inside the cabinet
let screen = body.insetBy(dx: 70, dy: 70)
ctx.addPath(CGPath(roundedRect: screen, cornerWidth: 122, cornerHeight: 122, transform: nil))
ctx.setFillColor(rgb(0x1b1240)); ctx.fillPath()
ctx.addPath(CGPath(roundedRect: screen.insetBy(dx: 1.5, dy: 1.5), cornerWidth: 121, cornerHeight: 121, transform: nil))
ctx.setStrokeColor(rgb(0xc8b9ff, 0.16)); ctx.setLineWidth(3); ctx.strokePath()

// 5 × 7 matrix: unlit dots, the X lit in ink, the centre in coin yellow
let lit: Set<String> = ["0,0", "4,0", "0,1", "4,1", "1,2", "3,2", "1,4", "3,4", "0,5", "4,5", "0,6", "4,6"]
let pitch: CGFloat = 76, r: CGFloat = 27
let gw = pitch * 4, gh = pitch * 6
let ox = 512 - gw / 2, oy = 512 - gh / 2
for row in 0..<7 {
    for col in 0..<5 {
        let c = CGPoint(x: ox + CGFloat(col) * pitch, y: oy + CGFloat(row) * pitch)
        let key = "\(col),\(row)"
        if col == 2 && row == 3 {
            ctx.setFillColor(rgb(0xffd23f, 0.16))
            ctx.fillEllipse(in: CGRect(x: c.x - r * 2.3, y: c.y - r * 2.3, width: r * 4.6, height: r * 4.6))
            ctx.setFillColor(rgb(0xffd23f, 0.3))
            ctx.fillEllipse(in: CGRect(x: c.x - r * 1.55, y: c.y - r * 1.55, width: r * 3.1, height: r * 3.1))
            ctx.setFillColor(rgb(0xffd23f))
        } else if lit.contains(key) {
            ctx.setFillColor(rgb(0xfff4f9))
        } else {
            ctx.setFillColor(rgb(0x2e2262))
        }
        ctx.fillEllipse(in: CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r))
    }
}

let img = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: img)
try! rep.representation(using: .png, properties: [:])!.write(to: out)
print("wrote \(out.path) \(px)px")
