import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
import updates

SHA='a'*40
OTHER='b'*40


class UpdateDiscoveryTests(unittest.TestCase):
    def local(self, revision=SHA, dirty='false'):
        return {part:{'version':'0.1.0','revision':revision,'sourceDirty':dirty} for part in ('backend','frontend')}

    def test_exact_commit_comparison_for_both_components(self):
        self.assertEqual(updates.compare(self.local(),SHA),'same')
        self.assertEqual(updates.compare(self.local(),OTHER),'different')

    def test_dirty_unknown_and_mixed_builds_are_never_current(self):
        self.assertEqual(updates.compare(self.local(dirty='true'),SHA),'local_changes')
        self.assertEqual(updates.compare(self.local(revision='unknown'),SHA),'unknown')
        self.assertEqual(updates.compare(self.local(dirty='unknown'),SHA),'unknown')
        local=self.local();local['frontend']['revision']=OTHER
        self.assertEqual(updates.compare(local,SHA),'mixed_versions')

    def test_disabled_integration_makes_no_network_request(self):
        def unexpected(*args,**kwargs):raise AssertionError('Network must remain disabled')
        result=updates.discover(updates.DEFAULTS,self.local(),fetch=unexpected)
        self.assertEqual(result['status'],'not_configured')
        self.assertFalse(result['installationAvailable'])
        self.assertEqual(result['branchComparison'],'unknown')

    def test_private_repository_failure_is_not_reported_as_current(self):
        def unavailable(*args,**kwargs):raise updates.DiscoveryError('repository_unavailable')
        result=updates.discover({**updates.DEFAULTS,'enabled':True},self.local(),fetch=unavailable)
        self.assertEqual(result['status'],'repository_unavailable')
        self.assertEqual(result['branchComparison'],'unknown')

    def test_release_tag_is_resolved_instead_of_target_branch(self):
        def fetch(repo,endpoint,token,optional=False):
            if endpoint=='/commits/main':return {'sha':OTHER}
            if endpoint=='/releases/latest':return {'tag_name':'v0.1.0','target_commitish':'main','body':'Notes'}
            if endpoint=='/commits/v0.1.0':return {'sha':SHA}
            raise AssertionError(endpoint)
        result=updates.discover({**updates.DEFAULTS,'enabled':True},self.local(),fetch=fetch)
        self.assertEqual(result['branchComparison'],'different')
        self.assertEqual(result['releaseComparison'],'same')
        self.assertFalse(result['installationAvailable'])

    def test_missing_release_still_preserves_branch_comparison(self):
        def fetch(repo,endpoint,token,optional=False):return None if optional else {'sha':SHA}
        result=updates.discover({**updates.DEFAULTS,'enabled':True},self.local(),fetch=fetch)
        self.assertEqual(result['status'],'no_release')
        self.assertEqual(result['branchComparison'],'same')
        self.assertEqual(result['releaseComparison'],'unknown')

    def test_credentials_are_only_sent_in_headers_and_are_not_returned(self):
        class Reply:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self,*args):return ('{"sha":"'+SHA+'"}').encode()
        with patch.object(urllib.request,'build_opener') as builder:
            builder.return_value.open.return_value=Reply()
            result=updates.github_json(updates.REPOSITORY,'/commits/main','PRIVATE_TEST_TOKEN')
            request=builder.return_value.open.call_args.args[0]
            self.assertEqual(request.headers['Authorization'],'Bearer PRIVATE_TEST_TOKEN')
            self.assertNotIn('PRIVATE_TEST_TOKEN',request.full_url)
            self.assertNotIn('PRIVATE_TEST_TOKEN',str(result))

    def test_redirects_cannot_leak_credentials(self):
        handler=updates.NoRedirect()
        self.assertIsNone(handler.redirect_request(None,None,302,'',{},'https://example.org'))


if __name__=='__main__':unittest.main()
