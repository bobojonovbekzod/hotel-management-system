#!/usr/bin/expect -f
set timeout 60
set local_file [lindex $argv 0]
set remote_file [lindex $argv 1]
spawn scp -o StrictHostKeyChecking=no $local_file root@138.249.7.136:$remote_file
expect {
    -nocase "password:" {
        send "U4NIKO7rcFmf\$qpt\r"
        exp_continue
    }
    eof
}
