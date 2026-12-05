# Parse original Compose YAML, not Docker Compose's normalized representation.
# The source must explicitly prevent creation of a missing CA bind source.
require "yaml"

target, path = ARGV
abort "FAIL: unknown Compose environment" unless %w[production staging].include?(target)
document = YAML.safe_load(File.read(path), aliases: true)
ca = target == "production" ? "supabase-ca.crt" : "staging-db-ca.crt"
source = "/etc/orbix/#{ca}"
destination = "/etc/ssl/orbix/#{ca}"
%w[backend web migrate].each do |service|
  mounts = document.fetch("services").fetch(service).fetch("volumes", [])
  matching = mounts.select do |mount|
    if mount.is_a?(Hash)
      mount["target"] == destination
    else
      mount.to_s.split(":")[1] == destination
    end
  end
  fail_check = ->(message) { abort "FAIL: #{target}/#{service} source YAML: #{message}" }
  fail_check.call("expected exactly one CA mount at #{destination}") unless matching.length == 1
  mount = matching.first
  fail_check.call("CA mount must use long bind syntax") unless mount.is_a?(Hash)
  fail_check.call("CA bind source/type mismatch") unless mount["type"] == "bind" && mount["source"] == source
  fail_check.call("CA mount must be read-only") unless mount["read_only"] == true
  bind = mount["bind"]
  fail_check.call("bind.create_host_path must explicitly be false") unless bind.is_a?(Hash) && bind.key?("create_host_path") && bind["create_host_path"] == false
end
