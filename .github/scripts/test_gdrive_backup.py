import base64, hashlib, io, json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile
import gdrive_backup as b

class BackupTests(unittest.TestCase):
    def test_salary_fixed_uses_asset_tag_not_head_commit(self):
        repo = b.PROJECTS["salary"][0]
        event = {"action":"completed","workflow_run":{"id":5,"event":"workflow_dispatch",
                   "head_branch":"main","head_sha":"1"*40,"conclusion":"success",
                   "head_repository":{"full_name":repo},"path":".github/workflows/build-android.yml"}}
        names = {"artifacts":[{"name":"SalaryCalculator_v2.2.28_fixed_upgrade.apk","expired":False}]}
        with patch.object(b,"github",return_value=names):
            self.assertEqual(b.event_target("salary","workflow_run",event,repo,None),
                             ("release","v2.2.28","SalaryCalculator_v2.2.28_fixed_upgrade.apk"))
        event["workflow_run"]["head_repository"]["full_name"]="different/repo"
        with self.assertRaisesRegex(ValueError,"in this repository"):
            b.event_target("salary","workflow_run",event,repo,None)

    def test_builder_push_uses_payload_sha(self):
        repo=b.PROJECTS["builder"][0]
        self.assertEqual(b.event_target("builder","push",{"ref":"refs/heads/main","after":"2"*40},repo,"3"*40),
                         ("web","2"*40,None))

    def test_manual_cannot_select_arbitrary_ref(self):
        with patch.dict(os.environ,{"GITHUB_REF":"refs/heads/main"}):
            with self.assertRaisesRegex(ValueError,"version tag"):
                b.event_target("builder","workflow_dispatch",{"inputs":{"tag":"refs/heads/main"}},"r/x",None)

    def test_scope_remote_and_live_upload_missing_secret(self):
        fixture_root="fakeTestRoot_a1b2c3"
        h=hashlib.sha256(fixture_root.encode()).hexdigest()
        raw=("[backup]\ntype=drive\ntoken="+json.dumps({"refresh_token":"mock_value"})+
             "\nroot_folder_id="+fixture_root+"\n")
        enc=lambda value:base64.b64encode(value.encode()).decode()
        self.assertIn("root_folder_id",b.sanitized_config(enc(raw),h))
        for value, fingerprint in ((raw,"0"*64),(raw+"service_account_file=test\n",h),(raw+"\n[extra]\ntype=local\n",h)):
            with self.assertRaisesRegex(ValueError,"not scoped"):
                b.sanitized_config(enc(value),fingerprint)
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ,{"RCLONE_CONF_BASE64":""}):
            src=Path(tmp); (src/"test.zip").touch()
            with self.assertRaisesRegex(ValueError,"repository secret"):
                b.upload(h,src)

    def test_reject_credential_pattern_in_tracked_source(self):
        output=io.BytesIO()
        with ZipFile(output,"w") as z:
            z.writestr("src/a.ts","-----BEGIN "+"PRIVATE KEY-----")
        with ZipFile(output) as z:
            with self.assertRaisesRegex(ValueError,"not uploaded"):
                b.verify_source_files(z)

    def test_apk_name(self):
        self.assertTrue(b.public_apk("builder","apk-v1.3","my-builder-1.3.apk"))
        self.assertTrue(b.public_apk("salary","v2.2.28","SalaryCalculator_v2.2.28_fixed_upgrade.apk"))
        self.assertFalse(b.public_apk("salary","v2.2.28","SalaryCalculator_v2.2.27_release.apk"))
        self.assertFalse(b.public_apk("builder","apk-v1.3","../my-builder-1.3.apk"))

if __name__=="__main__":
    unittest.main()
