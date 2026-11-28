"""Regression: a merged PR or an empty Xcode check suite is not a build receipt."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('receipt', Path(__file__).with_name('check-tf-receipt.py'))
receipt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(receipt)
SHA = 'a' * 40


def run(platform, status='in_progress', conclusion=None, sha=SHA, app='xcode-cloud', id=1):
    return dict(id=id, name=receipt.CHECKS[platform], status=status, conclusion=conclusion,
                head_sha=sha, app={'slug': app}, details_url='https://appstoreconnect.apple.com/')


class ReceiptTests(unittest.TestCase):
    def test_empty_suite_and_unrelated_checks_do_not_count(self):
        result = receipt.assess(SHA, ['ios', 'macos'], [dict(name='common-corpus', app={'slug': 'github-actions'})])
        self.assertEqual([r['state'] for r in result], ['missing', 'missing'])

    def test_wrong_commit_or_app_does_not_count(self):
        result = receipt.assess(SHA, ['ios'], [run('ios', sha='b'*40), run('ios', app='github-actions')])
        self.assertEqual(result[0]['state'], 'missing')

    def test_running_is_not_a_successful_upload(self):
        self.assertEqual(receipt.assess(SHA, ['ios'], [run('ios')])[0]['state'], 'in_progress')

    def test_failed_cancelled_and_skipped_are_not_success(self):
        for conclusion in ['failure', 'cancelled', 'skipped', 'timed_out', 'neutral']:
            self.assertEqual(receipt.assess(SHA, ['ios'], [run('ios', 'completed', conclusion)])[0]['state'], 'failed')

    def test_latest_attempt_wins(self):
        result = receipt.assess(SHA, ['macos'], [run('macos', 'completed', 'success', id=1), run('macos', 'completed', 'failure', id=2)])
        self.assertEqual(result[0]['state'], 'failed')

    def test_both_platforms_required(self):
        result = receipt.assess(SHA, ['ios', 'macos'], [run('ios', 'completed', 'success')])
        self.assertEqual([r['state'] for r in result], ['archive_succeeded', 'missing'])


if __name__ == '__main__':
    unittest.main()
