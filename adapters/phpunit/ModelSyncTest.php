<?php

declare(strict_types=1);

namespace Tests\Unit\Formal;

use PHPUnit\Framework\AssertionFailedError;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

#[CoversClass(FormalRule::class)]
final class ModelSyncTest extends TestCase
{
    /** The repo root, seen from tests/Unit/Formal/. Change the depth if the file lives elsewhere. */
    private const REPO_ROOT = __DIR__ . '/../../..';

    #[Test]
    public function it_should_list_every_modelled_component_when_manifests_exist(): void
    {
        $listed = $this->listedComponents();
        $modelled = $this->modelledComponents();

        $this->assertSame($modelled, $listed, 'formal/components.txt must list exactly the folders under formal/ that hold a manifest.json');
    }

    #[Test]
    public function it_should_keep_the_component_list_sorted_when_components_are_listed(): void
    {
        $listed = $this->listedComponents();
        $sorted = array_values(array_unique($listed));
        sort($sorted, SORT_STRING);

        $this->assertSame($sorted, $listed);
    }

    #[Test]
    public function it_should_fail_when_a_rule_does_not_hold(): void
    {
        $this->expectException(AssertionFailedError::class);

        FormalRule::check(false, null, 'negative control: a rule that does not hold');
    }

    #[Test]
    public function it_should_fail_when_a_known_violation_no_longer_reproduces(): void
    {
        $this->expectException(AssertionFailedError::class);

        FormalRule::check(true, 'negative-control', 'negative control: a known violation that no longer reproduces');
    }

    #[Test]
    public function it_should_pass_when_a_known_violation_still_reproduces(): void
    {
        FormalRule::check(false, 'positive-control', 'positive control');

        $this->addToAssertionCount(1);
    }

    /**
     * @return list<string>
     */
    private function listedComponents(): array
    {
        $text = (string) file_get_contents(self::REPO_ROOT . '/formal/components.txt');

        return array_values(array_filter(explode("\n", $text), fn (string $line): bool => $line !== ''));
    }

    /**
     * @return list<string>
     */
    private function modelledComponents(): array
    {
        $folders = array_map(fn (string $path): string => basename(dirname($path)), glob(self::REPO_ROOT . '/formal/*/manifest.json') ?: []);
        sort($folders, SORT_STRING);

        return $folders;
    }
}
