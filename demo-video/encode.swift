// Turns a list of still pictures into an MP4 (H.264) with a short cross-fade between them. Silent: the captions are in the pictures.
//   swiftc -O encode.swift -o encode        then        ./encode frames.json out.mp4
// frames.json: [{"file": "/path/frame-001.png", "seconds": 3.5}, ...]   (every picture must be the same size, 1080x1920 here)
import AVFoundation
import CoreGraphics
import Foundation
import ImageIO

struct Item: Decodable { let file: String; let seconds: Double }

let arguments = CommandLine.arguments
guard arguments.count == 3 else { print("usage: encode frames.json out.mp4"); exit(2) }
let items = try JSONDecoder().decode([Item].self, from: Data(contentsOf: URL(fileURLWithPath: arguments[1])))
guard !items.isEmpty else { print("no frames"); exit(2) }

func load(_ path: String) -> CGImage {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        print("cannot read \(path)"); exit(1)
    }
    return image
}

let first = load(items[0].file)
let width = first.width, height = first.height
let fps: Int32 = 30
let fade = 9 // frames of cross-fade (0.3 s)

let output = URL(fileURLWithPath: arguments[2])
try? FileManager.default.removeItem(at: output)
let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 2_500_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoMaxKeyFrameIntervalKey: 60],
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
])
writer.add(input)
writer.startWriting()
writer.startSession(atSourceTime: .zero)

func makeBuffer(_ image: CGImage, over previous: CGImage? = nil, alpha: CGFloat = 1) -> CVPixelBuffer {
    var buffer: CVPixelBuffer?
    CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_32BGRA, [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &buffer)
    let pixels = buffer!
    CVPixelBufferLockBaseAddress(pixels, [])
    let context = CGContext(data: CVPixelBufferGetBaseAddress(pixels), width: width, height: height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(pixels),
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    let rect = CGRect(x: 0, y: 0, width: width, height: height)
    if let previous = previous { context.draw(previous, in: rect) }
    context.setAlpha(alpha)
    context.draw(image, in: rect)
    CVPixelBufferUnlockBaseAddress(pixels, [])
    return pixels
}

var frameIndex: Int64 = 0
func append(_ buffer: CVPixelBuffer) {
    while !input.isReadyForMoreMediaData { usleep(1000) }
    adaptor.append(buffer, withPresentationTime: CMTime(value: frameIndex, timescale: fps))
    frameIndex += 1
}

var previous: CGImage? = nil
for item in items {
    let image = load(item.file)
    let total = max(Int(item.seconds * Double(fps)), fade + 1)
    if let previous = previous {
        for step in 0..<fade { append(makeBuffer(image, over: previous, alpha: CGFloat(step + 1) / CGFloat(fade + 1))) }
    }
    let still = makeBuffer(image)
    for _ in (previous == nil ? 0 : fade)..<total { append(still) }
    previous = image
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
if writer.status == .completed { print("wrote \(arguments[2]): \(Double(frameIndex) / Double(fps)) s") } else { print("failed: \(String(describing: writer.error))"); exit(1) }
