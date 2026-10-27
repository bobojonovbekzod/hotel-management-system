#!/usr/bin/expect -f
set timeout 60
set cmd [lindex $argv 0]
spawn ssh -o StrictHostKeyChecking=no root@138.249.7.136 $cmd
expect {
    -nocase "password:" {
        send "U4NIKO7rcFmf\$qpt\r"
        exp_continue
    }
    eof
}
