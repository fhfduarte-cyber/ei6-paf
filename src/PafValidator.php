<?php
declare(strict_types=1);

namespace Ei6;

/** Server-side validation of PAF documents. The database re-checks size/type with CHECK constraints. */
final class PafValidator
{
    private static function str(mixed $v, string $label, int $min, int $max): string
    {
        if (!is_string($v)) {
            Http::error(422, "$label must be text");
        }
        $v = trim($v);
        $len = mb_strlen($v, 'UTF-8');
        if ($len < $min || $len > $max || preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', $v)) {
            Http::error(422, "$label is invalid (length $min-$max, no control characters)");
        }
        return $v;
    }

    /** Rejects prototype-pollution style keys anywhere in the tree. */
    private static function scan(mixed $v, int $depth = 0): void
    {
        if ($depth > 40) {
            Http::error(422, 'Document is nested too deeply');
        }
        if (is_array($v)) {
            foreach ($v as $k => $x) {
                if (is_string($k) && in_array($k, ['__proto__', 'constructor', 'prototype'], true)) {
                    Http::error(422, 'Document contains a forbidden key');
                }
                self::scan($x, $depth + 1);
            }
        }
    }

    /** @return array{number:string,customer:string,created_on:string,payload:array} */
    public static function paf(array $b): array
    {
        $number = self::str($b['number'] ?? null, 'PAF #', 1, 40);
        $customer = self::str($b['customer'] ?? '', 'Customer', 0, 80);
        $date = (string) ($b['created_on'] ?? '');
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        if (!$d || $d->format('Y-m-d') !== $date) {
            Http::error(422, 'Created date is invalid');
        }
        $parts = $b['parts'] ?? null;
        if (!is_array($parts) || !array_is_list($parts) || count($parts) < 1 || count($parts) > 50) {
            Http::error(422, 'A PAF needs between 1 and 50 parts');
        }
        $clean = [];
        foreach ($parts as $p) {
            if (!is_array($p)) {
                Http::error(422, 'Invalid part');
            }
            $snap = $p['snap'] ?? null;
            if ($snap !== null && !is_array($snap)) {
                Http::error(422, 'Invalid calculator state');
            }
            $clean[] = [
                'desc' => self::str($p['desc'] ?? '', 'Part description', 0, 200),
                'grade' => self::str($p['grade'] ?? '', 'Requested Grade', 0, 60),
                'quoted' => self::str($p['quoted'] ?? '', 'Quoted Grade', 0, 60),
                'no' => self::str($p['no'] ?? '', 'Part #', 0, 60),
                'snap' => $snap,
            ];
        }
        self::scan($clean);
        return ['number' => $number, 'customer' => $customer, 'created_on' => $date, 'payload' => ['description' => self::str($b['description'] ?? '', 'Description', 0, 120), 'parts' => $clean]];
    }

    /** PAF v2 document: {meta, quote:{parts,frozen}|null, prod|null}. Stored as payload {v:2, meta, quote, prod}; meta also goes to the list column. */
    public static function pafV2(array $b): array
    {
        $v = $b['v2'] ?? null;
        if (!is_array($v) || !is_array($v['meta'] ?? null)) {
            Http::error(422, 'Invalid PAF document');
        }
        $meta = $v['meta'];
        $vn = max(1, (int) ($meta['vn'] ?? 1));
        $number = self::str($meta['no'] ?? null, 'PAF #', 1, $vn > 1 ? 34 : 40);
        $customer = self::str($meta['cust'] ?? '', 'Customer', 0, 80);
        $date = (string) ($meta['date'] ?? '');
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        if (!$d || $d->format('Y-m-d') !== $date) {
            Http::error(422, 'Created date is invalid');
        }
        if (!in_array($meta['status'] ?? null, ['draft', 'quoted', 'po', 'review', 'op'], true)) {
            Http::error(422, 'Invalid status');
        }
        $quote = $v['quote'] ?? null;
        if ($quote !== null) {
            $qp = is_array($quote) ? ($quote['parts'] ?? null) : null;
            if (!is_array($qp) || !array_is_list($qp) || count($qp) < 1 || count($qp) > 50) {
                Http::error(422, 'A PAF needs between 1 and 50 parts');
            }
        }
        $prod = $v['prod'] ?? null;
        if ($prod !== null && (!is_array($prod) || !is_array($prod['parts'] ?? null) || count($prod['parts']) > 50)) {
            Http::error(422, 'Invalid production data');
        }
        $meta['no'] = $number;
        $meta['cust'] = $customer;
        self::scan($meta);
        self::scan($quote);
        self::scan($prod);
        // Versions V2, V3... of a PAF are separate rows; the unique "number" column carries a "~V<n>" suffix, meta.no stays the PAF #.
        return [
            'number' => $vn > 1 ? $number . '~V' . $vn : $number,
            'customer' => $customer,
            'created_on' => $date,
            'meta' => $meta,
            'payload' => ['v' => 2, 'description' => self::str($meta['desc'] ?? '', 'Description', 0, 120), 'meta' => $meta, 'quote' => $quote, 'prod' => $prod],
        ];
    }

    /** Legacy (v1) or v2 body. */
    public static function any(array $b): array
    {
        return array_key_exists('v2', $b) ? self::pafV2($b) : self::paf($b);
    }

    public static function uuid(string $s): string
    {
        if (!preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $s)) {
            Http::error(404, 'Not found');
        }
        return strtolower($s);
    }
}
