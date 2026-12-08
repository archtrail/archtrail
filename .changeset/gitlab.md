---
"@archtrail/cli": minor
---

GitLab merge requests: `archtrail gitlab comment` writes one note per merge request with the architecture changes and before and after images (uploaded to the project), updated on every push. A CI template (`ci/gitlab/archtrail.gitlab-ci.yml`) adds it and `archtrail validate` to merge request pipelines. The Docker image now has `archtrail` on the PATH, so CI systems that run a script in it, like GitLab CI, can call it.
