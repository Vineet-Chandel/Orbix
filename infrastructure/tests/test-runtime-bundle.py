import importlib.util
import io
import pathlib
import tarfile
import tempfile
import unittest
import sys
sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location('runtime_bundle', pathlib.Path(__file__).parents[1] / 'scripts/runtime-bundle.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class RuntimeBundleTests(unittest.TestCase):
    def test_repeat_corruption_interruption_and_rollback_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            runtime = root / 'runtime'
            runtime.mkdir()
            (runtime / 'original').write_text('legacy remains')
            def bundle(name, value, extra=None):
                file = root / name
                with tarfile.open(file, 'w:gz') as archive:
                    for path in sorted(module.REQUIRED):
                        data = value.encode()
                        member = tarfile.TarInfo(path)
                        member.size = len(data)
                        archive.addfile(member, io.BytesIO(data))
                    if extra:
                        member = tarfile.TarInfo(extra)
                        member.size = 1
                        archive.addfile(member, io.BytesIO(b'x'))
                return file
            a = bundle('a.tgz', 'a')
            b = bundle('b.tgz', 'b')
            first = module.install(a, runtime, 'production', 'a'*12)
            self.assertEqual(module.install(a, runtime, 'production', 'a'*12), first)
            second = module.install(b, runtime, 'production', 'b'*12)
            self.assertEqual(runtime.resolve(), second.resolve())
            self.assertEqual((first/'compose.production.yaml').read_text(), 'a')
            self.assertEqual((root/'runtime-releases/legacy-runtime/original').read_text(), 'legacy remains')
            corrupted = root/'corrupt.tgz'
            corrupted.write_bytes(b.read_bytes()[:-12])
            for invalid in [corrupted, bundle('escape.tgz','x','../escape'), bundle('changed.tgz','x')]:
                with self.assertRaises((OSError, ValueError, EOFError, tarfile.TarError)):
                    module.install(invalid, runtime, 'production', 'a'*12)
                self.assertEqual(runtime.resolve(), second.resolve())
            # Simulate an interruption during extraction, before publishing.
            original = module.shutil.copyfileobj
            def interrupt(*_): raise KeyboardInterrupt()
            module.shutil.copyfileobj = interrupt
            try:
                with self.assertRaises(KeyboardInterrupt): module.install(b, runtime, 'staging', 'c'*12)
            finally: module.shutil.copyfileobj = original
            self.assertEqual(runtime.resolve(), second.resolve())
            self.assertFalse((root/'runtime-releases'/('staging-'+'c'*12)).exists())

if __name__ == '__main__': unittest.main()
