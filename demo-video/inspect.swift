// Prints a video's length, size and codec, and saves one frame as a picture, so the result can be looked at.
//   swiftc -O inspect.swift -o inspect        then        ./inspect video.mp4 [seconds frame.png]
import AVFoundation
import AppKit
import Foundation

let arguments = CommandLine.arguments
guard arguments.count >= 2 else { print("usage: inspect video.mp4 [seconds frame.png]"); exit(2) }
let asset = AVURLAsset(url: URL(fileURLWithPath: arguments[1]))
let semaphore = DispatchSemaphore(value: 0)
Task {
    let duration = try await asset.load(.duration).seconds
    let tracks = try await asset.loadTracks(withMediaType: .video)
    if let track = tracks.first {
        let size = try await track.load(.naturalSize)
        let formats = try await track.load(.formatDescriptions)
        let codec = formats.first.map { CMFormatDescriptionGetMediaSubType($0) }.map { String(format: "%c%c%c%c", ($0 >> 24) & 255, ($0 >> 16) & 255, ($0 >> 8) & 255, $0 & 255) } ?? "?"
        print("duration \(String(format: "%.1f", duration)) s, \(Int(size.width))x\(Int(size.height)), codec \(codec), video tracks \(tracks.count), audio tracks \(try await asset.loadTracks(withMediaType: .audio).count)")
    } else { print("no video track") }
    if arguments.count == 4, let at = Double(arguments[2]) {
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        let image = try await generator.image(at: CMTime(seconds: at, preferredTimescale: 600)).image
        let rep = NSBitmapImageRep(cgImage: image)
        try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: arguments[3]))
        print("saved frame at \(at) s to \(arguments[3])")
    }
    semaphore.signal()
}
semaphore.wait()
