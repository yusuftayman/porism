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
            "Known violation {$knownViolation} no longer reproduces; this case no longer breaks the rule: drop its marker, and set the rule to holds in its manifest once no case needs one. {$detail}",
        );
    }
}
