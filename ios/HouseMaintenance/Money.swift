import Foundation
import CoreFoundation

enum Money {
    private static let maximumMinor = Decimal(100_000_000_000 as Int64)

    private static func formatter(currency: String) -> NumberFormatter {
        let formatter = NumberFormatter()
        formatter.numberStyle = .currency
        formatter.currencyCode = currency
        var digits: Int32 = 0
        var increment: Double = 0
        if CFNumberFormatterGetDecimalInfoForCurrencyCode(currency as CFString, &digits, &increment) {
            formatter.minimumFractionDigits = Int(digits)
            formatter.maximumFractionDigits = Int(digits)
        }
        return formatter
    }

    private static func scale(currency: String) -> Decimal {
        let digits = formatter(currency: currency).maximumFractionDigits
        return (0..<max(0, min(digits, 6))).reduce(Decimal(1)) { value, _ in value * 10 }
    }

    static func minorUnits(from input: String, currency: String) -> Int? {
        let normalized = input.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: ",", with: ".")
        guard normalized.range(of: #"^[0-9]+(\.[0-9]+)?$"#, options: .regularExpression) != nil,
              let value = Decimal(string: normalized, locale: Locale(identifier: "en_US_POSIX")), value >= 0 else { return nil }
        let scaled = value * scale(currency: currency)
        guard !scaled.isNaN, scaled <= maximumMinor else { return nil }
        var source = scaled
        var integral = Decimal()
        NSDecimalRound(&integral, &source, 0, .plain)
        guard integral == scaled else { return nil }
        return NSDecimalNumber(decimal: integral).intValue
    }

    static func display(_ minor: Int, currency: String) -> String {
        let value = Decimal(minor) / scale(currency: currency)
        return formatter(currency: currency).string(from: NSDecimalNumber(decimal: value)) ?? "\(value) \(currency)"
    }

    static func editable(_ minor: Int, currency: String) -> String {
        NSDecimalNumber(decimal: Decimal(minor) / scale(currency: currency)).stringValue
    }
}
