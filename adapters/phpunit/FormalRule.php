<?php

declare(strict_types=1);

namespace Tests\Unit\Formal;

use PHPUnit\Framework\Assert;

final class FormalRule
{
    /**
     * @param  non-empty-string|null  $knownViolation
     */
    public static function check(bool $holds, ?string $knownViolation, string $detail): void
    {
        if ($knownViolation === null) {
            Assert::assertTrue($holds, $detail);

            return;
        }

        Assert::assertFalse(
            $holds,
            "Known violation {$knownViolation} no longer reproduces; the code was fixed, so drop the marker from the row and the table. {$detail}",
        );
    }
}
