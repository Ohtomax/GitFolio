import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createGitHubDeploymentProvider } from '../../dist/providers/github-deploy.js';

export const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40), D = 'd'.repeat(40);
export function fixture() {
  const projectId = randomUUID(), deploymentId = randomUUID(), calls = [];
  const user = { id: 123, login: 'fixture-user' };
  const state = { repo: null, marker: null, head: A, pages: null, builds: [], status: 'building', failRef: false, checks: 0,
    files: new Map([['README.md', 'A repository README']]), blobs: new Map(), commits: 0 };
  let newMarker, newFiles;
  const request = async (route, input) => {
    calls.push({ route, input });
    const missing = () => { throw { status: 404 }; };
    switch (route) {
      case 'GET /user': return user;
      case 'GET /repos/{owner}/{repo}': return state.repo ?? missing();
      case 'POST /user/repos': return state.repo = { id: 456, name: input.name, description: input.description,
        owner: user, default_branch: 'main', private: false, archived: false, permissions: { admin: true } };
      case 'PATCH /repos/{owner}/{repo}': state.repo.default_branch = input.default_branch; return state.repo;
      case 'GET /repos/{owner}/{repo}/contents/{path}':
        assert.equal(input.ref, state.head);
        return state.marker ? { type: 'file', encoding: 'base64', content: Buffer.from(JSON.stringify(state.marker)).toString('base64') } : missing();
      case 'GET /repos/{owner}/{repo}/git/ref/{ref}':
        if (input.ref === 'heads/gitfolio' && state.repo.default_branch !== 'gitfolio') return missing();
        return { object: { sha: state.head } };
      case 'GET /repos/{owner}/{repo}/git/commits/{commit_sha}': return { sha: state.head, tree: { sha: B }, message: state.marker ? `GitFolio deploy ${state.marker.deploymentId}` : 'Initial commit' };
      case 'GET /repos/{owner}/{repo}/git/trees/{tree_sha}': return { truncated: false, tree: [...state.files.keys()].map((path) => ({ path, type: 'blob' })) };
      case 'POST /repos/{owner}/{repo}/git/refs': return {};
      case 'POST /repos/{owner}/{repo}/git/blobs': {
        assert.equal(input.encoding, 'base64');
        const sha = randomUUID().replaceAll('-', '').padEnd(40, '0');
        state.blobs.set(sha, Buffer.from(input.content, 'base64'));
        return { sha };
      }
      case 'POST /repos/{owner}/{repo}/git/trees':
        newMarker = JSON.parse(input.tree.find(file => file.path === '.gitfolio.json').content);
        newFiles = new Map(state.files);
        for (const file of input.tree) {
          if (file.sha === null) { assert.ok(newFiles.delete(file.path)); continue; }
          newFiles.set(file.path, file.content ?? state.blobs.get(file.sha));
        }
        return { sha: C };
      case 'POST /repos/{owner}/{repo}/git/commits':
        return { sha: state.commits++ === 0 ? D : randomUUID().replaceAll('-', '').padEnd(40, '0') };
      case 'PATCH /repos/{owner}/{repo}/git/refs/{ref}':
        assert.equal(input.force, false); if (state.failRef) throw { status: 422, message: 'private-provider-data' };
        state.head = input.sha; state.marker = newMarker; state.files = newFiles; return {};
      case 'GET /repos/{owner}/{repo}/pages': return state.pages ?? missing();
      case 'POST /repos/{owner}/{repo}/pages': case 'PUT /repos/{owner}/{repo}/pages':
        return state.pages = { html_url: 'https://fixture-user.github.io/portfolio/', cname: null, ...input };
      case 'POST /repos/{owner}/{repo}/pages/builds': return {};
      case 'GET /repos/{owner}/{repo}/pages/builds/latest': return { commit: state.head, status: state.status };
      case 'GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs': assert.equal(input.event, 'workflow_dispatch'); return { workflow_runs: state.builds };
      case 'POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches': return {};
      default: throw new Error('Unexpected route: ' + route);
    }
  };
  const provider = createGitHubDeploymentProvider('fixture-token-never-log', request, async () => { state.checks++; });
  return { projectId, deploymentId, calls, user, state, provider, request };
}
